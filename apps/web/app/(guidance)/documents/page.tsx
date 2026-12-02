import type { Metadata } from "next";
import DocumentsPage from "../../../components/guidance-pages/documents";

export const metadata: Metadata = {
  title: "配布資料の案内 | 企業ガイダンス | Taskly",
  alternates: { canonical: "/documents/" },
};

export default function Page() {
  return <DocumentsPage />;
}
