package diag

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"testing"
	"time"
)

func TestBenchmarkTokenEncodeDecode(t *testing.T) {
	tok := &BenchmarkToken{
		Version:   1,
		IranAddr:  "198.51.100.25",
		Port:      8443,
		Token:     "test-secret-token-12345",
		ExpiresAt: time.Now().Add(30 * time.Minute),
	}

	link, err := tok.Encode()
	if err != nil {
		t.Fatalf("encode failed: %v", err)
	}

	if len(link) < 20 || link[:10] != "zb-test://" {
		t.Fatalf("unexpected link format: %s", link)
	}

	decoded, err := DecodeBenchmarkToken(link)
	if err != nil {
		t.Fatalf("decode failed: %v", err)
	}

	if decoded.IranAddr != tok.IranAddr {
		t.Errorf("expected addr %s, got %s", tok.IranAddr, decoded.IranAddr)
	}
	if decoded.Port != tok.Port {
		t.Errorf("expected port %d, got %d", tok.Port, decoded.Port)
	}
	if decoded.Token != tok.Token {
		t.Errorf("expected token %s, got %s", tok.Token, decoded.Token)
	}
}

func TestBenchmarkRunner(t *testing.T) {
	// Mock probe server
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/benchmark/probe" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	}))
	defer ts.Close()

	u, err := url.Parse(ts.URL)
	if err != nil {
		t.Fatal(err)
	}
	host, portStr, _ := netSplitHostPort(u.Host)
	port, _ := strconv.Atoi(portStr)

	runner := NewBenchmarkRunner()
	report, err := runner.RunBenchmark(context.Background(), host, port, port, "", "tok")
	if err != nil {
		t.Fatalf("run benchmark failed: %v", err)
	}

	if len(report.Results) == 0 {
		t.Fatal("expected at least 1 protocol result")
	}

	if report.BestMethod == "" {
		t.Error("expected non-empty best method")
	}

	t.Logf("Benchmark complete: BestMethod=%s BestDirection=%s ResultsCount=%d",
		report.BestMethod, report.BestDirection, len(report.Results))
}

func netSplitHostPort(hp string) (string, string, error) {
	idx := len(hp) - 1
	for idx >= 0 && hp[idx] != ':' {
		idx--
	}
	if idx < 0 {
		return hp, "80", nil
	}
	return hp[:idx], hp[idx+1:], nil
}
