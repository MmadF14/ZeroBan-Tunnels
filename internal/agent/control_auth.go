package agent

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"strconv"
	"time"
)

const (
	// HeaderTimestamp is the HTTP header holding Unix epoch milliseconds.
	HeaderTimestamp = "X-ZeroBan-Timestamp"
	// HeaderSignature is the HTTP header holding the hex-encoded HMAC-SHA256 signature.
	HeaderSignature = "X-ZeroBan-Signature"

	// MaxClockSkew allowed for request timestamp verification.
	MaxClockSkew = 30 * time.Second
)

// SignRequest computes HMAC-SHA256 signature for the given request parameters.
func SignRequest(secret []byte, method, path string, timestamp int64, body []byte) string {
	mac := hmac.New(sha256.New, secret)
	payload := fmt.Sprintf("%s\n%s\n%d\n%s", method, path, timestamp, string(body))
	mac.Write([]byte(payload))
	return hex.EncodeToString(mac.Sum(nil))
}

// VerifyRequest verifies the HMAC-SHA256 signature on an incoming HTTP request.
func VerifyRequest(r *http.Request, secret []byte, body []byte, now time.Time) error {
	tsStr := r.Header.Get(HeaderTimestamp)
	if tsStr == "" {
		return fmt.Errorf("missing %s header", HeaderTimestamp)
	}

	sigHex := r.Header.Get(HeaderSignature)
	if sigHex == "" {
		return fmt.Errorf("missing %s header", HeaderSignature)
	}

	tsMillis, err := strconv.ParseInt(tsStr, 10, 64)
	if err != nil {
		return fmt.Errorf("invalid %s header: %w", HeaderTimestamp, err)
	}

	reqTime := time.UnixMilli(tsMillis)
	skew := now.Sub(reqTime)
	if skew < 0 {
		skew = -skew
	}
	if skew > MaxClockSkew {
		return fmt.Errorf("timestamp skew too large (%v > %v)", skew, MaxClockSkew)
	}

	expectedSig := SignRequest(secret, r.Method, r.URL.Path, tsMillis, body)
	if !hmac.Equal([]byte(sigHex), []byte(expectedSig)) {
		return fmt.Errorf("invalid signature")
	}

	return nil
}
