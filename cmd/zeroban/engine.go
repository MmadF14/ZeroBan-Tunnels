package main

import (
	"context"
	"fmt"
	"log/slog"
	"net"
	"net/netip"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/agent"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/kerneltun"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/rathole"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/ssaead"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/tlsrev"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/udpaead"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/wscdn"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/engine"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

// runEngine connects to the store, loads the tunnel config, constructs the TUN
// device and carrier, and pumps data-plane packets until interrupted.
func runEngine(name string) error {
	dbPath := os.Getenv("ZEROBAN_DB")
	if dbPath == "" {
		dbPath = "/etc/zeroban/zeroban.db"
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	sigChan := make(chan os.Signal, 1)
	signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		<-sigChan
		cancel()
	}()

	st, err := store.Open(ctx, dbPath)
	if err != nil {
		return fmt.Errorf("open store at %s: %w", dbPath, err)
	}
	defer st.Close()

	t, err := st.GetTunnelByName(ctx, name)
	if err != nil {
		return fmt.Errorf("get tunnel %s: %w", name, err)
	}

	if !t.Enabled {
		return fmt.Errorf("tunnel %s is disabled in store", name)
	}

	prefix, err := netip.ParsePrefix(t.Subnet)
	if err != nil {
		return fmt.Errorf("parse subnet %s: %w", t.Subnet, err)
	}

	var side tun.Side
	if t.Role == config.RoleIran {
		side = tun.SideIran
	} else {
		side = tun.SideKharej
	}

	localIP, peerIP, err := tun.AddrsFromSubnet(prefix, side)
	if err != nil {
		return fmt.Errorf("derive tunnel IPs: %w", err)
	}

	logger := slog.Default().With(slog.String("tunnel", t.Name))

	// Check if this is a native Linux kernel tunnel
	isKernel := false
	switch t.EffectiveMethod() {
	case config.MethodWireGuard,
		config.MethodAmneziaWG,
		config.Method6to4,
		config.Method6to4GRE,
		config.MethodSIT,
		config.MethodIPIP,
		config.MethodGRE,
		config.MethodIP6GRE,
		config.MethodIPIP6,
		config.MethodIP6IP6,
		config.MethodXFRMIPsec,
		config.MethodFOUGRE,
		config.MethodGUEIPIP,
		config.MethodECMPLanes,
		config.MethodEoIP,
		config.MethodGRETAP,
		config.MethodIP6GRETAP,
		config.MethodVXLAN:
		isKernel = true
	}

	remoteAddr := t.EffectiveAddr()
	p := strings.ToLower(t.Profile)
	isDirect := strings.Contains(p, "direct") || strings.Contains(p, "forward")
	if t.Role == config.RoleIran && isDirect && t.ActiveAddr != "" {
		remoteAddr = t.ActiveAddr
	}
	if t.Role == config.RoleKharej && !isDirect && t.IranAddr != "" {
		remoteAddr = t.IranAddr
	}

	if isKernel {
		c, err := kerneltun.New(kerneltun.Config{
			TunnelName: t.Name,
			Method:     t.EffectiveMethod(),
			Role:       t.Role,
			RemoteAddr: remoteAddr,
			LocalIP:    localIP.String(),
			PeerIP:     peerIP.String(),
			Port:       t.EffectivePort(),
			Secret:     t.Secret,
			Subnet:     t.Subnet,
			MTU:        t.MTU,
			AWGJc:      t.AWGJc,
			AWGJmin:    t.AWGJmin,
			AWGJmax:    t.AWGJmax,
			AWGS1:      t.AWGS1,
			AWGS2:      t.AWGS2,
			AWGH1:      t.AWGH1,
			AWGH2:      t.AWGH2,
			AWGH3:      t.AWGH3,
			AWGH4:      t.AWGH4,
		}, logger)
		if err != nil {
			return fmt.Errorf("create kernel carrier for %s: %w", t.Name, err)
		}
		if err := c.Start(ctx); err != nil {
			return fmt.Errorf("start kernel carrier %s: %w", t.Name, err)
		}
		defer c.Close()

		logger.Info("kernel tunnel active; running native line-rate routing", "method", t.EffectiveMethod(), "role", t.Role, "port", t.EffectivePort())
		ctrlSrv := startEngineControlServer(st, &t, localIP, logger)
		if ctrlSrv != nil {
			defer func() {
				stopCtx, stopCancel := context.WithTimeout(context.Background(), 3*time.Second)
				defer stopCancel()
				_ = ctrlSrv.Stop(stopCtx)
			}()
		}
		<-ctx.Done()
		return nil
	}

	tunMTU := t.MTU
	effMethod := t.EffectiveMethod()
	if (effMethod == config.MethodRUDPFEC || effMethod == config.MethodKCPFEC || (effMethod == config.MethodUDPAEAD && t.FECEnabled)) && tunMTU > 1320 {
		// Prevent UDP+FEC+AEAD outer packet fragmentation (>1472B Ethernet/PPPoE payload)
		tunMTU = 1320
	}

	tunDev, err := tun.Create(tun.Config{
		Name:  t.Name,
		Local: localIP,
		Peer:  peerIP,
		MTU:   tunMTU,
	})
	if err != nil {
		return fmt.Errorf("create TUN device zb-%s: %w", t.Name, err)
	}
	defer tunDev.Close()

	ctrlSrv := startEngineControlServer(st, &t, localIP, logger)
	if ctrlSrv != nil {
		defer func() {
			stopCtx, stopCancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer stopCancel()
			_ = ctrlSrv.Stop(stopCtx)
		}()
	}

	var c carrier.Carrier
	switch t.EffectiveMethod() {
	case config.MethodUDPAEAD, config.MethodRUDPFEC, config.MethodKCPFEC, config.MethodGOSTQUIC, config.MethodPacket, config.MethodBackPack:
		effMethod := t.EffectiveMethod()
		profile := strings.TrimSpace(t.Profile)
		appendFraming := func(base, tag string) string {
			low := strings.ToLower(base)
			if strings.Contains(low, tag) {
				return base
			}
			if base == "" {
				return tag
			}
			return base + "-" + tag
		}
		switch effMethod {
		case config.MethodPacket, config.MethodBackPack:
			profile = appendFraming(profile, udpaead.ProfilePacketEntropy)
		case config.MethodRUDPFEC, config.MethodKCPFEC:
			profile = appendFraming(profile, udpaead.ProfileGaming)
		case config.MethodGOSTQUIC:
			profile = appendFraming(profile, udpaead.ProfileQUIC)
		}

		fecEnabled := t.FECEnabled
		if effMethod == config.MethodRUDPFEC || effMethod == config.MethodKCPFEC {
			fecEnabled = true
		}
		fecData := t.FECData
		if fecData <= 0 {
			if effMethod == config.MethodKCPFEC {
				fecData = 8
			} else {
				fecData = 10
			}
		}
		fecParity := t.FECParity
		if fecParity <= 0 {
			if effMethod == config.MethodKCPFEC {
				fecParity = 2
			} else {
				fecParity = 3
			}
		}
		fecTimeout := t.FECTimeoutMS
		if fecTimeout <= 0 {
			if effMethod == config.MethodKCPFEC {
				fecTimeout = 5
			} else {
				fecTimeout = 10
			}
		}
		entropyMode := t.EntropyMode
		if entropyMode == "" {
			if effMethod == config.MethodRUDPFEC || effMethod == config.MethodKCPFEC {
				entropyMode = udpaead.EntropyModeGaming
			} else if effMethod == config.MethodPacket || effMethod == config.MethodBackPack {
				entropyMode = udpaead.EntropyModeMaxStealth
			} else {
				entropyMode = udpaead.EntropyModeBalanced
			}
		}

		c, err = udpaead.New(udpaead.Config{
			TunnelName:   t.Name,
			Role:         t.Role,
			Profile:      profile,
			IranAddr:     remoteAddr,
			Port:         t.EffectivePort(),
			Secret:       t.Secret,
			MTU:          t.MTU,
			FECEnabled:   fecEnabled,
			FECData:      fecData,
			FECParity:    fecParity,
			FECTimeoutMS: fecTimeout,
			FECAdaptive:  t.FECAdaptive,
			EntropyMode:  entropyMode,
		}, logger)
	case config.MethodTLSRev, config.MethodGOSTGRPC:
		c, err = tlsrev.New(tlsrev.Config{
			TunnelName: t.Name,
			Role:       t.Role,
			IranAddr:   remoteAddr,
			Port:       t.EffectivePort(),
			Secret:     t.Secret,
			SNI:        t.SNI,
			Profile:    t.Profile,
			DecoyAddr:  t.DecoyAddr,
		}, logger)
	case config.MethodWSCDN, config.MethodRatholeWS, config.MethodNginxWSDecoy:
		profile := t.Profile
		if t.EffectiveMethod() == config.MethodNginxWSDecoy && profile == "" {
			profile = "nginx-decoy"
		}
		useTLS := t.SNI != "" || t.EffectiveMethod() == config.MethodNginxWSDecoy
		c, err = wscdn.New(wscdn.Config{
			TunnelName:  t.Name,
			Role:        t.Role,
			IranAddr:    remoteAddr,
			Port:        t.EffectivePort(),
			Secret:      t.Secret,
			SNI:         t.SNI,
			Profile:     profile,
			UseTLS:      useTLS,
			InsecureTLS: true,
			DecoyAddr:   t.DecoyAddr,
		}, logger)
	case config.MethodSSAEAD:
		c, err = ssaead.New(ssaead.Config{
			TunnelName: t.Name,
			Role:       t.Role,
			IranAddr:   remoteAddr,
			Port:       t.EffectivePort(),
			Secret:     t.Secret,
			Profile:    t.Profile,
		}, logger)
	case config.MethodRathole, config.MethodRatholeNoise, config.MethodRatholeTCP, config.MethodRatholeTLS, config.MethodBackhaul:
		profile := t.Profile
		if t.EffectiveMethod() == config.MethodRatholeNoise && profile == "" {
			profile = "noise"
		} else if t.EffectiveMethod() == config.MethodRatholeTCP && profile == "" {
			profile = "tcp"
		} else if t.EffectiveMethod() == config.MethodRatholeTLS && profile == "" {
			profile = "tls"
		} else if t.EffectiveMethod() == config.MethodBackhaul && profile == "" {
			profile = "backhaul"
		}
		c, err = rathole.New(rathole.Config{
			TunnelName: t.Name,
			Role:       t.Role,
			IranAddr:   remoteAddr,
			Port:       t.EffectivePort(),
			Secret:     t.Secret,
			Profile:    profile,
			DecoyAddr:  t.DecoyAddr,
		}, logger)
	default:
		return fmt.Errorf("unsupported tunnel method: %s", t.Method)
	}
	if err != nil {
		return fmt.Errorf("create carrier for %s: %w", t.Name, err)
	}

	eng, err := engine.New(engine.Config{
		TunnelName: t.Name,
	}, tunDev, c, logger)
	if err != nil {
		return fmt.Errorf("init engine %s: %w", t.Name, err)
	}

	logger.Info("starting zeroban engine", "method", t.EffectiveMethod(), "role", t.Role, "port", t.EffectivePort())
	return eng.Run(ctx)
}

func startEngineControlServer(st *store.Store, t *config.Tunnel, localIP netip.Addr, logger *slog.Logger) *agent.ControlServer {
	if len(t.Secret) != config.SecretSize || !localIP.IsValid() {
		return nil
	}
	addr := net.JoinHostPort(localIP.String(), strconv.Itoa(config.DefaultAgentPort))
	cs := agent.NewControlServer(agent.ControlServerConfig{
		TunnelName: t.Name,
		Role:       t.Role,
		Secret:     t.Secret,
		ListenAddr: addr,
	}, nil, nil, logger)
	cs.SetConfigSyncer(agent.NewSafeConfigSyncer(st, nil, logger))
	if err := cs.Start(); err != nil {
		logger.Warn("control server failed to bind tunnel IP (remote sync unavailable)", "addr", addr, "err", err.Error())
		return nil
	}
	return cs
}
