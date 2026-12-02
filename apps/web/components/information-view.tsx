import { Button } from "@openameba/spindle-ui/Button";
import type { Guidance } from "../lib/types";
import { EmptyState, Message } from "./guidance-feedback";
import { Icon } from "./icons";
import { useOffline } from "./offline-context";
import { useDocumentNavigation } from "./use-document-navigation";

function withContentKeys<T>(items: T[], content: (item: T) => string) {
  const occurrences = new Map<string, number>();
  return items.map((item) => {
    const text = content(item);
    const occurrence = occurrences.get(text) || 0;
    occurrences.set(text, occurrence + 1);
    return { item, key: JSON.stringify([text, occurrence]) };
  });
}

export default function InformationView({
  data,
  onExpired,
  scope,
}: {
  data: Guidance;
  onExpired: () => void;
  scope: string;
}) {
  const { offline } = useOffline();
  const { error, opening, openDocument } = useDocumentNavigation(
    onExpired,
    scope,
  );
  const documents = data.documents.filter(
    (item) => item.mime_type === "application/pdf",
  );
  return (
    <>
      <div className="view-heading">
        <h1>配布資料の案内</h1>
      </div>
      {error && <Message error>{error}</Message>}
      {documents.length > 0 && (
        <section className="information-documents" aria-label="PDF資料">
          {documents.map((item) => (
            <Button
              key={item.id}
              variant="outlined"
              disabled={offline || opening}
              onClick={() => void openDocument(item.id)}
            >
              {item.title}
              <Icon name="document" size={16} />
            </Button>
          ))}
        </section>
      )}
      {(data.notice_sections?.length || data.notices.length) > 0 ? (
        <div className="notice-sections">
          {data.notice_sections?.length
            ? data.notice_sections.map((section) => (
                <section
                  key={section.id}
                  aria-labelledby={`notice-${section.id}`}
                >
                  <h2 id={`notice-${section.id}`}>{section.title}</h2>
                  {withContentKeys(section.blocks, (block) =>
                    block.type === "paragraph"
                      ? block.text
                      : JSON.stringify(block.items),
                  ).map(({ item: block, key }) =>
                    block.type === "paragraph" ? (
                      <p key={key}>{block.text}</p>
                    ) : (
                      <ul key={key}>
                        {withContentKeys(block.items, (item) => item).map(
                          ({ item, key: itemKey }) => (
                            <li key={itemKey}>{item}</li>
                          ),
                        )}
                      </ul>
                    ),
                  )}
                </section>
              ))
            : withContentKeys(data.notices, (notice) => notice).map(
                ({ item: notice, key }) => <p key={key}>{notice}</p>,
              )}
        </div>
      ) : (
        <EmptyState title="配布資料の案内はありません" />
      )}
    </>
  );
}
