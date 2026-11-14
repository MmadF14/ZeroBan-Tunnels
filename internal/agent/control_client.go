package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"strings"
	"time"
)

// ControlClient connects to a peer agent's control API over the tunnel.
type ControlClient struct {
	client  *http.Client
	baseURL string
	secret  []byte
}

// NewControlClient returns a new ControlClient for targetAddr (e.g. "10.88.1.2:5188").
func NewControlClient(targetAddr string, secret []byte, timeout time.Duration) *ControlClient {
	if timeout <= 0 {
		timeout = 5 * time.Second
	}
	if !strings.HasPrefix(targetAddr, "http://") && !strings.HasPrefix(targetAddr, "https://") {
		targetAddr = "http://" + targetAddr
	}
	return &ControlClient{
		client:  &http.Client{Timeout: timeout},
		baseURL: strings.TrimRight(targetAddr, "/"),
		secret:  secret,
	}
}

// Ping sends an authenticated ping to the peer.
func (c *ControlClient) Ping(ctx context.Context) (*PingResponse, error) {
	var resp PingResponse
	err := c.doRequest(ctx, http.MethodGet, "/v1/ping", nil, &resp)
	if err != nil {
		return nil, err
	}
	return &resp, nil
}

// ClockSkew calculates the estimated clock offset between this server and the remote peer.
// Positive offset means remote peer clock is ahead of local clock.
func (c *ControlClient) ClockSkew(ctx context.Context) (time.Duration, error) {
	t0 := time.Now()
	var resp ClockResponse
	err := c.doRequest(ctx, http.MethodGet, "/v1/clock", nil, &resp)
	if err != nil {
		return 0, err
	}
	t1 := time.Now()

	rtt := t1.Sub(t0)
	remoteTimeAtReceive := time.Unix(0, resp.ServerTimeNs).Add(rtt / 2)
	skew := remoteTimeAtReceive.Sub(t1)
	return skew, nil
}

// Counters fetches data-plane statistics from the peer.
func (c *ControlClient) Counters(ctx context.Context) (map[string]uint64, error) {
	var resp CountersResponse
	err := c.doRequest(ctx, http.MethodGet, "/v1/counters", nil, &resp)
	if err != nil {
		return nil, err
	}
	return resp.Counters, nil
}

// BanCheck queries the peer's ban-check endpoint for potential firewall blocking.
func (c *ControlClient) BanCheck(ctx context.Context, peerIP netip.Addr) (*BanReport, error) {
	reqBody := BanCheckRequest{PeerIP: peerIP.String()}
	bodyBytes, err := json.Marshal(reqBody)
	if err != nil {
		return nil, err
	}

	var resp BanReport
	err = c.doRequest(ctx, http.MethodPost, "/v1/ban-check", bodyBytes, &resp)
	if err != nil {
		return nil, err
	}
	return &resp, nil
}

// RelayAlert forwards a Telegram alert message through the remote peer's control endpoint.
func (c *ControlClient) RelayAlert(ctx context.Context, botToken, chatID, text, parseMode string) (*AlertRelayResponse, error) {
	reqBody := AlertRelayRequest{
		BotToken:  botToken,
		ChatID:    chatID,
		Text:      text,
		ParseMode: parseMode,
	}
	bodyBytes, err := json.Marshal(reqBody)
	if err != nil {
		return nil, fmt.Errorf("marshal alert relay request: %w", err)
	}

	var resp AlertRelayResponse
	err = c.doRequest(ctx, http.MethodPost, "/v1/alert-relay", bodyBytes, &resp)
	if err != nil {
		return nil, err
	}
	return &resp, nil
}

func (c *ControlClient) doRequest(ctx context.Context, method, path string, body []byte, dest any) error {
	url := c.baseURL + path
	var bodyReader io.Reader
	if len(body) > 0 {
		bodyReader = bytes.NewReader(body)
	}

	req, err := http.NewRequestWithContext(ctx, method, url, bodyReader)
	if err != nil {
		return fmt.Errorf("control client new request: %w", err)
	}

	ts := time.Now().UnixMilli()
	sig := SignRequest(c.secret, method, path, ts, body)

	req.Header.Set(HeaderTimestamp, fmt.Sprintf("%d", ts))
	req.Header.Set(HeaderSignature, sig)
	if len(body) > 0 {
		req.Header.Set("Content-Type", "application/json")
	}

	httpResp, err := c.client.Do(req)
	if err != nil {
		return fmt.Errorf("control client request to %s: %w", path, err)
	}
	defer httpResp.Body.Close()

	respBytes, err := io.ReadAll(httpResp.Body)
	if err != nil {
		return fmt.Errorf("control client read body: %w", err)
	}

	if httpResp.StatusCode != http.StatusOK {
		return fmt.Errorf("control API %s returned HTTP %d: %s", path, httpResp.StatusCode, string(respBytes))
	}

	if dest != nil {
		if err := json.Unmarshal(respBytes, dest); err != nil {
			return fmt.Errorf("control API decode response: %w", err)
		}
	}

	return nil
}
