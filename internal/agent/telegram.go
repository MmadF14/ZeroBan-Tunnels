package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

// TelegramSender performs direct HTTP delivery to the Telegram Bot API.
type TelegramSender struct {
	BaseURL string
	Client  *http.Client
}

// NewTelegramSender creates a sender targeting the official Telegram Bot API or test server.
func NewTelegramSender(baseURL string, timeout time.Duration) *TelegramSender {
	if baseURL == "" {
		baseURL = "https://api.telegram.org"
	}
	if timeout <= 0 {
		timeout = 5 * time.Second
	}
	return &TelegramSender{
		BaseURL: strings.TrimRight(baseURL, "/"),
		Client:  &http.Client{Timeout: timeout},
	}
}

// Send submits a sendMessage request directly to the Telegram Bot API.
func (s *TelegramSender) Send(ctx context.Context, botToken, chatID, text, parseMode string) error {
	if botToken == "" || chatID == "" {
		return errors.New("telegram: bot_token and chat_id are required")
	}
	url := fmt.Sprintf("%s/bot%s/sendMessage", s.BaseURL, botToken)
	payload := map[string]string{
		"chat_id": chatID,
		"text":    text,
	}
	if parseMode != "" {
		payload["parse_mode"] = parseMode
	}
	b, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("marshal telegram payload: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(b))
	if err != nil {
		return fmt.Errorf("new telegram request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.Client.Do(req)
	if err != nil {
		return fmt.Errorf("direct telegram post: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("telegram API returned HTTP %d: %s", resp.StatusCode, string(body))
	}
	return nil
}

// PeerClientFactoryFunc builds a ControlClient for a given tunnel peer.
type PeerClientFactoryFunc func(ctx context.Context, t *config.Tunnel) (*ControlClient, error)

// AlertManagerConfig configures the AlertManager.
type AlertManagerConfig struct {
	Store             *store.Store
	Sender            *TelegramSender
	PeerClientFactory PeerClientFactoryFunc
	Logger            *slog.Logger
}

// AlertManager manages alert delivery with automatic peer relay fallback.
type AlertManager struct {
	store             *store.Store
	sender            *TelegramSender
	peerClientFactory PeerClientFactoryFunc
	logger            *slog.Logger

	mu       sync.Mutex
	lastSent map[string]time.Time
}

// NewAlertManager creates a new AlertManager.
func NewAlertManager(cfg AlertManagerConfig) *AlertManager {
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	if cfg.Sender == nil {
		cfg.Sender = NewTelegramSender("", 5*time.Second)
	}
	return &AlertManager{
		store:             cfg.Store,
		sender:            cfg.Sender,
		peerClientFactory: cfg.PeerClientFactory,
		logger:            cfg.Logger.With(slog.String("subsystem", "alerts")),
		lastSent:          make(map[string]time.Time),
	}
}

// SendAlert delivers an alert message. It tries direct delivery first, and if that fails
// (e.g., due to Telegram being filtered), it relays through an active tunnel peer.
func (m *AlertManager) SendAlert(ctx context.Context, title, message string) error {
	settings, err := m.store.ListSettings(ctx)
	if err != nil {
		return fmt.Errorf("alerts: get settings: %w", err)
	}

	enabled := settings["telegram_enabled"]
	if enabled != "true" && enabled != "1" {
		m.logger.Debug("telegram alerts disabled in settings")
		return nil
	}

	botToken := settings["telegram_bot_token"]
	chatID := settings["telegram_chat_id"]
	if botToken == "" || chatID == "" {
		m.logger.Warn("telegram alerts enabled but bot_token or chat_id is missing")
		return errors.New("telegram alerts enabled but bot_token or chat_id is missing")
	}

	// Debounce duplicate alerts within 30 seconds
	dedupKey := title + "::" + message
	m.mu.Lock()
	if last, ok := m.lastSent[dedupKey]; ok && time.Since(last) < 30*time.Second {
		m.mu.Unlock()
		m.logger.Debug("alert debounced", "title", title)
		return nil
	}
	m.lastSent[dedupKey] = time.Now()
	m.mu.Unlock()

	formattedText := fmt.Sprintf("<b>[ZeroBan Alert] %s</b>\n\n%s\n\n<i>Time: %s</i>",
		escapeHTML(title),
		escapeHTML(message),
		time.Now().Format("2006-01-02 15:04:05 MST"),
	)

	// 1. Attempt direct send
	directErr := m.sender.Send(ctx, botToken, chatID, formattedText, "HTML")
	if directErr == nil {
		m.logger.Info("alert delivered directly via telegram", "title", title)
		return nil
	}

	m.logger.Warn("direct telegram delivery failed, attempting peer relay", "title", title, "err", directErr)

	// 2. Attempt relay through peer
	relayErr := m.relayThroughPeers(ctx, botToken, chatID, formattedText)
	if relayErr == nil {
		m.logger.Info("alert delivered successfully via peer relay", "title", title)
		return nil
	}

	return fmt.Errorf("direct failed: %v; relay failed: %w", directErr, relayErr)
}

// Send2FACode delivers a one-time verification code for panel 2FA authentication.
// It tries direct delivery first, and falls back to peer relay if Telegram is censored.
func (m *AlertManager) Send2FACode(ctx context.Context, code string) error {
	settings, err := m.store.ListSettings(ctx)
	if err != nil {
		return fmt.Errorf("alerts: get settings: %w", err)
	}

	botToken := settings["telegram_bot_token"]
	chatID := settings["telegram_chat_id"]
	if botToken == "" || chatID == "" {
		return errors.New("telegram bot_token or chat_id is missing")
	}

	formattedText := fmt.Sprintf("🔐 <b>[ZeroBan Security]</b>\n\nYour 2FA verification code is:\n\n<code>%s</code>\n\n<i>Valid for 3 minutes. Do not share this code with anyone.</i>",
		escapeHTML(code),
	)

	// 1. Attempt direct send
	directErr := m.sender.Send(ctx, botToken, chatID, formattedText, "HTML")
	if directErr == nil {
		m.logger.Info("2FA verification code delivered directly via telegram")
		return nil
	}

	m.logger.Warn("direct telegram 2FA delivery failed, attempting peer relay", "err", directErr)

	// 2. Attempt relay through peer
	relayErr := m.relayThroughPeers(ctx, botToken, chatID, formattedText)
	if relayErr == nil {
		m.logger.Info("2FA verification code delivered successfully via peer relay")
		return nil
	}

	return fmt.Errorf("direct failed: %v; relay failed: %w", directErr, relayErr)
}

func (m *AlertManager) relayThroughPeers(ctx context.Context, botToken, chatID, text string) error {
	tunnels, err := m.store.ListTunnels(ctx)
	if err != nil {
		return fmt.Errorf("list tunnels: %w", err)
	}

	var lastErr error
	relayed := false

	for _, t := range tunnels {
		if !t.Enabled {
			continue
		}

		var client *ControlClient
		if m.peerClientFactory != nil {
			client, err = m.peerClientFactory(ctx, &t)
		} else {
			client, err = defaultPeerClient(ctx, &t)
		}

		if err != nil {
			lastErr = err
			continue
		}

		resp, err := client.RelayAlert(ctx, botToken, chatID, text, "HTML")
		if err != nil {
			lastErr = err
			continue
		}

		if !resp.Success {
			lastErr = fmt.Errorf("peer %s returned error: %s", t.Name, resp.Error)
			continue
		}

		relayed = true
		break
	}

	if !relayed {
		if lastErr == nil {
			return errors.New("no enabled tunnels available for alert relay")
		}
		return fmt.Errorf("all peer relays failed: %w", lastErr)
	}

	return nil
}

func defaultPeerClient(_ context.Context, t *config.Tunnel) (*ControlClient, error) {
	prefix, err := netip.ParsePrefix(t.Subnet)
	if err != nil {
		return nil, fmt.Errorf("parse subnet %s: %w", t.Subnet, err)
	}
	var side tun.Side
	if t.Role == config.RoleIran {
		side = tun.SideIran
	} else {
		side = tun.SideKharej
	}
	_, peerIP, err := tun.AddrsFromSubnet(prefix, side)
	if err != nil {
		return nil, fmt.Errorf("derive peer ip: %w", err)
	}

	addr := net.JoinHostPort(peerIP.String(), fmt.Sprintf("%d", config.DefaultAgentPort))
	return NewControlClient(addr, t.Secret, 5*time.Second), nil
}

func escapeHTML(s string) string {
	s = strings.ReplaceAll(s, "&", "&amp;")
	s = strings.ReplaceAll(s, "<", "&lt;")
	s = strings.ReplaceAll(s, ">", "&gt;")
	return s
}
