package server

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
)

func TestMySQLPublicPreviewIsBoundedAndPrivateAPIsRemainProtected(t *testing.T) {
	f := newMySQLAPIFixture(t)
	companies := syntheticPreviewCompanies()
	privateCompanies := []map[string]any{}
	for _, company := range companies {
		privateCompanies = append(privateCompanies, map[string]any{"id": company.Session + "-private-id", "name": company.Name, "session": company.Session, "booth": company.Booth, "industries": company.Industries, "private_note": "Must never become public", "url": "https://private.example.test/company"})
	}
	payload, err := json.Marshal(map[string]any{"companies": privateCompanies, "assignments": []any{map[string]any{"number": 7, "visits": []string{"private"}}}, "event": map[string]any{"task_actions": map[string]any{"url": "https://private.example.test/survey"}}, "documents": []any{map[string]any{"file_name": "private.pdf"}}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec("UPDATE guidance_dataset SET payload=? WHERE id=1", payload); err != nil {
		t.Fatal(err)
	}
	assertPublicPreview(t, f.send(t, http.DefaultClient, "GET", "/api/preview", "", 200))
	client := f.login(t, "synthetic-preview-student")
	assertPublicPreview(t, f.send(t, client, "GET", "/api/preview", "", 200))
	// The SQLStore method itself is capped, before an HTTP response is built.
	rows, err := (SQLStore{DB: f.db}).PreviewCompanies(context.Background())
	if err != nil || len(rows) != previewCompanyLimit {
		t.Fatalf("SQL sample is not capped: %d %v", len(rows), err)
	}
	for _, query := range []string{"?limit=4", "?offset=3", "?q=Delta", "?id=PM-private-id", "?seed=1", "?"} {
		f.send(t, http.DefaultClient, "GET", "/api/preview"+query, "", 400)
	}
	for _, method := range []string{"POST", "PUT", "DELETE", "PATCH"} {
		f.send(t, http.DefaultClient, method, "/api/preview", "", 405)
	}
	for _, route := range []struct{ method, path string }{
		{"GET", "/api/guidance"}, {"GET", "/api/home"}, {"GET", "/api/bookmarks"},
		{"GET", "/api/preferences"}, {"GET", "/api/documents/guide"}, {"GET", "/api/documents/guide/url"},
		{"PUT", "/api/home/tasks/visit-survey-1"}, {"PUT", "/api/bookmarks/AM-1"},
	} {
		f.send(t, http.DefaultClient, route.method, route.path, "", 401)
	}
	var full map[string]any
	if err := json.Unmarshal(f.send(t, client, "GET", "/api/guidance", "", 200), &full); err != nil {
		t.Fatal(err)
	}
	if len(full["companies"].([]any)) != 4 || full["documents"] == nil || full["assignments"] == nil {
		t.Fatal("authenticated dataset was truncated by the public preview")
	}
	for _, invalid := range []string{
		`{"companies":[{"name":"Synthetic","session":"AM","booth":1,"industries":[{"private":"no"}]}]}`,
		`{"companies":[{"name":null,"session":"AM","booth":1,"industries":[]}]}`,
		`{"companies":[{"session":"AM","booth":1,"industries":[]}]}`,
	} {
		if _, err := f.db.Exec("UPDATE guidance_dataset SET payload=? WHERE id=1", invalid); err != nil {
			t.Fatal(err)
		}
		f.send(t, http.DefaultClient, "GET", "/api/preview", "", 503)
	}
	if _, err := f.db.Exec("UPDATE guidance_dataset SET payload=? WHERE id=1", `{"companies":[{"name":"Synthetic","session":"AM","booth":1,"industries":null}]}`); err != nil {
		t.Fatal(err)
	}
	var normalized struct {
		Companies []PreviewCompany `json:"companies"`
	}
	if err := json.Unmarshal(f.send(t, http.DefaultClient, "GET", "/api/preview", "", 200), &normalized); err != nil || len(normalized.Companies) != 1 || normalized.Companies[0].Industries == nil {
		t.Fatalf("SQL null industries not normalized: %#v %v", normalized, err)
	}
	if _, err := f.db.Exec("UPDATE guidance_dataset SET payload=JSON_OBJECT('companies',JSON_ARRAY()) WHERE id=1"); err != nil {
		t.Fatal(err)
	}
	if got := string(f.send(t, http.DefaultClient, "GET", "/api/preview", "", 200)); got != "{\"companies\":[]}\n" {
		t.Fatalf("empty SQL preview: %s", got)
	}
	if _, err := f.db.Exec("DELETE FROM guidance_dataset"); err != nil {
		t.Fatal(err)
	}
	f.send(t, http.DefaultClient, "GET", "/api/preview", "", 200)
	f.app.previewLimit = newFlowLimiter(1, 1)
	f.send(t, http.DefaultClient, "GET", "/api/preview", "", 200)
	f.send(t, http.DefaultClient, "GET", "/api/preview", "", 429)
	if _, err := f.db.Exec("RENAME TABLE guidance_dataset TO guidance_preview_failure_fixture"); err != nil {
		t.Fatal(err)
	}
	defer f.db.Exec("RENAME TABLE guidance_preview_failure_fixture TO guidance_dataset")
	f.app.previewLimit = newFlowLimiter(5, 60)
	f.send(t, http.DefaultClient, "GET", "/api/preview", "", 503)
}
