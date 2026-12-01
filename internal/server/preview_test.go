package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
)

type publicOnlyStore struct{ *fakeStore }

type oversizedPreviewStore struct{ *fakeStore }

func (f oversizedPreviewStore) PreviewCompanies(context.Context) ([]PreviewCompany, error) {
	return syntheticPreviewCompanies(), nil
}

func (f publicOnlyStore) Dataset(context.Context) (json.RawMessage, error) {
	panic("public preview must not fetch the private dataset")
}
func (f publicOnlyStore) Session(context.Context, string) ([]byte, time.Time, error) {
	panic("public preview must not inspect an account")
}

func syntheticPreviewCompanies() []PreviewCompany {
	return []PreviewCompany{
		{Name: "Hidden Delta", Session: "PM", Booth: 1, Industries: []string{"Private sample outside the cap"}},
		{Name: "Synthetic Gamma", Session: "AM", Booth: 3, Industries: []string{}},
		{Name: "Synthetic Beta", Session: "AM", Booth: 2, Industries: []string{"Software"}},
		{Name: "Synthetic Alpha", Session: "AM", Booth: 1, Industries: []string{"Manufacturing"}},
	}
}

func assertPublicPreview(t *testing.T, payload []byte) {
	t.Helper()
	var actual map[string]any
	if err := json.Unmarshal(payload, &actual); err != nil {
		t.Fatal(err)
	}
	// Exact structural equality makes every public field an explicit allowlist.
	var expected map[string]any
	if err := json.Unmarshal([]byte(`{"companies":[{"name":"Synthetic Alpha","session":"AM","booth":1,"industries":["Manufacturing"]},{"name":"Synthetic Beta","session":"AM","booth":2,"industries":["Software"]},{"name":"Synthetic Gamma","session":"AM","booth":3,"industries":[]}]}`), &expected); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(actual, expected) {
		t.Fatalf("public sample changed or exposed fields outside its allowlist: %s", payload)
	}
}

func TestPreviewFixedAllowlistIgnoresAccountAndPrivateDataset(t *testing.T) {
	s, f := testServer(t)
	f.previewCompanies = syntheticPreviewCompanies()
	s.store = publicOnlyStore{f}
	s.client.Transport = roundTripFunc(func(*http.Request) (*http.Response, error) {
		t.Fatal("public preview called an identity or Taskly service")
		return nil, errors.New("unexpected external request")
	})
	var previous string
	for _, cookie := range []*http.Cookie{nil, {Name: s.sessionCookieName(), Value: strings.Repeat("a", 43)}, {Name: s.sessionCookieName(), Value: strings.Repeat("b", 43)}, {Name: s.sessionCookieName(), Value: "invalid"}} {
		response := request(s, "GET", "/api/preview", cookie, s.config.UIOrigin)
		requireStatus(t, response, 200)
		assertPublicPreview(t, response.Body.Bytes())
		if previous != "" && previous != response.Body.String() {
			t.Fatal("account cookies changed the public sample")
		}
		previous = response.Body.String()
		if response.Header().Get("Cache-Control") != "no-store" || response.Header().Get("Set-Cookie") != "" {
			t.Fatal("public sample must not set account cookies or be stored in private caches")
		}
	}
}

func TestPreviewRejectsAllEnumerationParameters(t *testing.T) {
	s, f := testServer(t)
	f.previewCompanies = syntheticPreviewCompanies()
	for _, query := range []string{"?", "?limit=100", "?offset=3", "?page=2", "?q=Delta", "?search=Delta", "?id=PM-1", "?seed=2", "?session=PM", "?booth=1", "?limit=3&offset=0", "?%", "?unknown="} {
		response := request(s, "GET", "/api/preview"+query, nil, "")
		requireStatus(t, response, 400)
		if response.Body.String() != "{\"error\":\"preview_parameters_not_allowed\"}\n" || response.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("invalid query returned sample data or became cacheable")
		}
	}
	for _, path := range []string{"/api/preview/PM-1", "/api/preview/3"} {
		requireStatus(t, request(s, "GET", path, nil, ""), 404)
	}
	requireStatus(t, request(s, "POST", "/api/preview", nil, s.config.UIOrigin), 405)
}

func TestPreviewUnavailableEmptyAndRateLimit(t *testing.T) {
	s, f := testServer(t)
	response := request(s, "GET", "/api/preview", nil, "")
	requireStatus(t, response, 200)
	if response.Body.String() != "{\"companies\":[]}\n" {
		t.Fatal("empty preview must be a bounded empty list")
	}
	f.errorPreview = errors.New("private database error")
	response = request(s, "GET", "/api/preview", nil, "")
	requireStatus(t, response, 503)
	if strings.Contains(response.Body.String(), "private") || response.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("failed preview leaked storage details or became cacheable")
	}
	s.previewLimit = newFlowLimiter(1, 1)
	requireStatus(t, request(s, "GET", "/api/preview", nil, ""), 503)
	response = request(s, "GET", "/api/preview", nil, "")
	requireStatus(t, response, 429)
	if response.Header().Get("Retry-After") != "1" || response.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("preview limiter needs bounded retry guidance and no-store")
	}
}

func TestPreviewEnforcesResponseCapEvenIfAStoreReturnsTooMuch(t *testing.T) {
	s, f := testServer(t)
	s.store = oversizedPreviewStore{f}
	response := request(s, "GET", "/api/preview", nil, "")
	requireStatus(t, response, 200)
	var result struct {
		Companies []PreviewCompany `json:"companies"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if len(result.Companies) != previewCompanyLimit {
		t.Fatal("preview response exceeded its cap")
	}
}

func TestPreviewDoesNotUnlockPrivateRoutes(t *testing.T) {
	s, _ := testServer(t)
	for _, route := range []struct{ method, path string }{
		{"GET", "/api/guidance"}, {"GET", "/api/me"}, {"GET", "/api/home"},
		{"GET", "/api/preferences"}, {"PUT", "/api/preferences"},
		{"GET", "/api/bookmarks"}, {"PUT", "/api/bookmarks/AM-1"}, {"DELETE", "/api/bookmarks/AM-1"},
		{"GET", "/api/documents/guide"}, {"GET", "/api/documents/guide/url"}, {"PUT", "/api/home/tasks/visit-survey-1"},
	} {
		requireStatus(t, request(s, route.method, route.path, nil, s.config.UIOrigin), 401)
	}
}

func TestSQLPreviewUsesOnlyFixedProjectionAndLimit(t *testing.T) {
	s, mock := mockStore(t)
	rows := sqlmock.NewRows([]string{"name", "session", "booth", "industries"}).AddRow("Synthetic Alpha", "AM", 1, `["Manufacturing"]`)
	mock.ExpectQuery(regexp.QuoteMeta(previewCompaniesQuery)).WillReturnRows(rows)
	companies, err := s.PreviewCompanies(context.Background())
	if err != nil || len(companies) != 1 || companies[0].Name != "Synthetic Alpha" || !reflect.DeepEqual(companies[0].Industries, []string{"Manufacturing"}) {
		t.Fatalf("projected company not returned: %#v %v", companies, err)
	}
	for _, mode := range []string{"query", "scan", "industries", "rows", "empty", "null industries"} {
		t.Run(mode, func(t *testing.T) {
			query := mock.ExpectQuery(regexp.QuoteMeta(previewCompaniesQuery))
			unavailable := errors.New("storage unavailable")
			switch mode {
			case "query":
				query.WillReturnError(unavailable)
			case "scan":
				query.WillReturnRows(sqlmock.NewRows([]string{"name", "session", "booth", "industries"}).AddRow(nil, "AM", 1, `[]`))
			case "industries":
				query.WillReturnRows(sqlmock.NewRows([]string{"name", "session", "booth", "industries"}).AddRow("Synthetic", "AM", 1, `[{"private":"no"}]`))
			case "rows":
				query.WillReturnRows(sqlmock.NewRows([]string{"name", "session", "booth", "industries"}).AddRow("Synthetic", "AM", 1, `[]`).RowError(0, unavailable))
			case "empty":
				query.WillReturnRows(sqlmock.NewRows([]string{"name", "session", "booth", "industries"}))
			case "null industries":
				query.WillReturnRows(sqlmock.NewRows([]string{"name", "session", "booth", "industries"}).AddRow("Synthetic", "AM", 1, `null`))
			}
			companies, err := s.PreviewCompanies(context.Background())
			if mode == "empty" || mode == "null industries" {
				if err != nil || companies == nil || (mode == "null industries" && companies[0].Industries == nil) {
					t.Fatalf("empty lists not normalized: %#v %v", companies, err)
				}
			} else if err == nil {
				t.Fatal("preview storage failure hidden")
			}
		})
	}
}
