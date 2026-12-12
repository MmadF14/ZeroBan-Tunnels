package panel

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"sync"
	"time"
)

const (
	SessionCookieName = "zb_session"
	DefaultSessionTTL = 24 * time.Hour
)

// Session represents an authenticated user session.
type Session struct {
	Token     string
	Username  string
	CreatedAt time.Time
	ExpiresAt time.Time
}

// SessionManager manages active user sessions.
type SessionManager struct {
	mu       sync.RWMutex
	sessions map[string]*Session
	ttl      time.Duration
}

// NewSessionManager creates a new SessionManager.
func NewSessionManager(ttl time.Duration) *SessionManager {
	if ttl <= 0 {
		ttl = DefaultSessionTTL
	}
	return &SessionManager{
		sessions: make(map[string]*Session),
		ttl:      ttl,
	}
}

// TTL returns the currently configured session lifetime.
func (sm *SessionManager) TTL() time.Duration {
	sm.mu.RLock()
	defer sm.mu.RUnlock()
	return sm.ttl
}

// SetTTL updates the session lifetime for new and active sessions.
func (sm *SessionManager) SetTTL(ttl time.Duration) {
	if ttl <= 0 {
		ttl = DefaultSessionTTL
	}
	sm.mu.Lock()
	defer sm.mu.Unlock()
	sm.ttl = ttl
	now := time.Now()
	for k, s := range sm.sessions {
		if now.After(s.ExpiresAt) {
			delete(sm.sessions, k)
			continue
		}
		s.ExpiresAt = now.Add(ttl)
	}
}

// CreateSession generates a new session for username.
func (sm *SessionManager) CreateSession(username string) (*Session, error) {
	tokenBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		return nil, fmt.Errorf("generate session token: %w", err)
	}

	sm.mu.Lock()
	defer sm.mu.Unlock()

	token := hex.EncodeToString(tokenBytes)
	now := time.Now()
	s := &Session{
		Token:     token,
		Username:  username,
		CreatedAt: now,
		ExpiresAt: now.Add(sm.ttl),
	}
	sm.sessions[token] = s
	return s, nil
}

// ValidateSession checks if token is valid and not expired, extending sliding keep-alive TTL on activity.
func (sm *SessionManager) ValidateSession(token string) (*Session, bool) {
	now := time.Now()
	sm.mu.RLock()
	s, ok := sm.sessions[token]
	if !ok || now.After(s.ExpiresAt) {
		sm.mu.RUnlock()
		return nil, false
	}
	ttl := sm.ttl
	needsExtend := s.ExpiresAt.Sub(now) < ttl-time.Minute
	cp := *s
	sm.mu.RUnlock()

	if needsExtend {
		sm.mu.Lock()
		if s2, ok2 := sm.sessions[token]; ok2 && !now.After(s2.ExpiresAt) {
			s2.ExpiresAt = now.Add(sm.ttl)
			cp = *s2
		}
		sm.mu.Unlock()
	}

	return &cp, true
}

// RevokeSession deletes the session associated with token.
func (sm *SessionManager) RevokeSession(token string) {
	sm.mu.Lock()
	defer sm.mu.Unlock()
	delete(sm.sessions, token)
}

// SetSessionCookie writes the session cookie onto the HTTP response.
func SetSessionCookie(w http.ResponseWriter, token string, ttl time.Duration, secure bool, path string) {
	if path == "" {
		path = "/"
	}
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    token,
		Path:     path,
		MaxAge:   int(ttl.Seconds()),
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteStrictMode,
	})
}

// ClearSessionCookie clears the session cookie from the browser.
func ClearSessionCookie(w http.ResponseWriter, path string) {
	if path == "" {
		path = "/"
	}
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    "",
		Path:     path,
		MaxAge:   -1,
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
	})
}
