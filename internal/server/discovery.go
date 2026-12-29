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
