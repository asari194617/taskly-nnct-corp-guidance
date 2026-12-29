package server

import (
	"encoding/json"
	"net/http"
	"strings"
)

func (s *Server) discovery(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	w.Header().Set("Link", "<"+s.config.UIOrigin+`/.well-known/api-catalog>; rel="api-catalog"`)
	w.Header().Add("Vary", "Accept")
	if strings.EqualFold(strings.TrimSpace(r.Header.Get("Accept")), "text/markdown") {
		w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
		_, _ = w.Write([]byte("# Taskly 企業ガイダンス API\n\n参加企業や見学の進捗は認証済みクライアントから利用できます。\n\n[公開案内](" + s.config.UIOrigin + "/)\n"))
		return
	}
	w.Header().Set("Content-Type", "application/json")
	body := map[string]string{"service": "Taskly 企業ガイダンス API", "website": s.config.UIOrigin}
	if s.config.MCPEnabled {
		body["mcp"] = s.mcpResource()
		body["oauth_protected_resource"] = s.mcpMetadataURL()
	}
	_ = json.NewEncoder(w).Encode(body)
}

func (s *Server) registerDiscoveryRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /robots.txt", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte("User-agent: *\nAllow: /\nContent-Signal: search=no, ai-train=no, ai-input=yes\nSitemap: " + s.config.APIOrigin + "/sitemap.xml\n"))
	})
	mux.HandleFunc("GET /sitemap.xml", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/xml; charset=utf-8")
		_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>` + s.config.APIOrigin + `/</loc></url></urlset>`))
	})
	for _, path := range []string{
		"/.well-known/api-catalog", "/.well-known/ai-catalog.json", "/.well-known/ard.json",
		"/.well-known/agent-card.json", "/.well-known/agent-skills/index.json",
		"/.well-known/agent-skills/nnct-guidance-mcp/SKILL.md",
	} {
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, s.config.UIOrigin+path, http.StatusTemporaryRedirect)
		})
	}
	if s.config.MCPEnabled {
		mux.HandleFunc("GET /mcp/server-card", func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, s.config.UIOrigin+"/.well-known/mcp/server-card.json", http.StatusTemporaryRedirect)
		})
	}
}
