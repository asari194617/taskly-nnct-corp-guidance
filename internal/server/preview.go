package server

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"time"
)

const previewCompanyLimit = 3

// PreviewCompany is the entire public company allowlist. Keep it separate from
// authenticated catalog models so new private fields cannot become public.
type PreviewCompany struct {
	Name       string   `json:"name"`
	Session    string   `json:"session"`
	Booth      int      `json:"booth"`
	Industries []string `json:"industries"`
}

// Only these columns and at most three rows cross the database boundary. The
// fixed order and lack of parameters make the public sample non-pageable.
const previewCompaniesQuery = `SELECT company.name,company.session,company.booth,
	COALESCE(JSON_EXTRACT(dataset.payload, CONCAT('$.companies[',company.ordinal-1,'].industries')),JSON_ARRAY())
	FROM guidance_dataset AS dataset,
	JSON_TABLE(dataset.payload,'$.companies[*]' COLUMNS (
		ordinal FOR ORDINALITY,
		name VARCHAR(255) PATH '$.name' ERROR ON EMPTY ERROR ON ERROR,
		session VARCHAR(2) PATH '$.session' ERROR ON EMPTY ERROR ON ERROR,
		booth INT PATH '$.booth' ERROR ON EMPTY ERROR ON ERROR
	)) AS company
	WHERE dataset.id=1
	ORDER BY company.session,company.booth,company.name
	LIMIT 3`

func (s SQLStore) PreviewCompanies(ctx context.Context) ([]PreviewCompany, error) {
	rows, err := s.DB.QueryContext(ctx, previewCompaniesQuery)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	companies := []PreviewCompany{}
	for rows.Next() {
		var company PreviewCompany
		var industries []byte
		if err := rows.Scan(&company.Name, &company.Session, &company.Booth, &industries); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(industries, &company.Industries); err != nil {
			return nil, err
		}
		if company.Industries == nil {
			company.Industries = []string{}
		}
		companies = append(companies, company)
	}
	return companies, rows.Err()
}

func (s *Server) preview(w http.ResponseWriter, r *http.Request) {
	// Do not use any account, query or header to vary the sample. This endpoint
	// deliberately does not call protect, Session, Dataset or an identity API.
	if r.URL.RawQuery != "" || r.URL.ForceQuery {
		failure(w, http.StatusBadRequest, "preview_parameters_not_allowed")
		return
	}
	if allowed, retry := s.previewLimit.allow(time.Now()); !allowed {
		w.Header().Set("Retry-After", strconv.Itoa(retry))
		failure(w, http.StatusTooManyRequests, "preview_rate_limited")
		return
	}
	companies, err := s.store.PreviewCompanies(r.Context())
	if err != nil {
		failure(w, http.StatusServiceUnavailable, "preview_unavailable")
		return
	}
	if len(companies) > previewCompanyLimit {
		companies = companies[:previewCompanyLimit]
	}
	if companies == nil {
		companies = []PreviewCompany{}
	}
	respond(w, http.StatusOK, struct {
		Companies []PreviewCompany `json:"companies"`
	}{companies})
}
