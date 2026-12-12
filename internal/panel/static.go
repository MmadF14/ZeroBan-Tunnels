package panel

import (
	"embed"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

//go:embed dist/*
var distFS embed.FS

// StaticHandler returns an http.Handler that serves embedded frontend assets and falls back to index.html for SPA routing.
func StaticHandler() http.Handler {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		return http.NotFoundHandler()
	}

	fileServer := http.FileServer(http.FS(sub))

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Never intercept API routes
		if strings.HasPrefix(r.URL.Path, "/api") || strings.Contains(r.URL.Path, "/api/") {
			http.NotFound(w, r)
			return
		}

		cleanPath := strings.TrimPrefix(r.URL.Path, "/")
		if cleanPath == "" {
			cleanPath = "index.html"
		}

		// Direct check in embedded filesystem
		if f, err := sub.Open(cleanPath); err == nil {
			_ = f.Close()
			fileServer.ServeHTTP(w, r)
			return
		}

		// If URL contains assets/ (e.g. /prefix/assets/foo.js or /nested/assets/foo.css)
		if idx := strings.Index(cleanPath, "assets/"); idx != -1 {
			assetPath := cleanPath[idx:]
			if f, err := sub.Open(assetPath); err == nil {
				_ = f.Close()
				r2 := r.Clone(r.Context())
				r2.URL.Path = "/" + assetPath
				fileServer.ServeHTTP(w, r2)
				return
			}
		}

		// If nested SPA route requests root-level icon/static file (e.g. /tunnels/shield.svg)
		if strings.Contains(cleanPath, "/") {
			base := path.Base(cleanPath)
			if base != "" && base != "index.html" && strings.Contains(base, ".") {
				if f, err := sub.Open(base); err == nil {
					_ = f.Close()
					r2 := r.Clone(r.Context())
					r2.URL.Path = "/" + base
					fileServer.ServeHTTP(w, r2)
					return
				}
			}
		}

		// Never return index.html for static asset extensions
		lower := strings.ToLower(cleanPath)
		if strings.HasSuffix(lower, ".js") || strings.HasSuffix(lower, ".css") ||
			strings.HasSuffix(lower, ".svg") || strings.HasSuffix(lower, ".png") ||
			strings.HasSuffix(lower, ".ico") || strings.HasSuffix(lower, ".woff") ||
			strings.HasSuffix(lower, ".woff2") || strings.HasSuffix(lower, ".map") {
			http.NotFound(w, r)
			return
		}

		// Fallback to index.html for SPA client-side routes
		r.URL.Path = "/"
		fileServer.ServeHTTP(w, r)
	})
}
