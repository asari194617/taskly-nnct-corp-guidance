import type { Metadata } from "next";
import SearchPage from "../../../components/guidance-pages/search";

export const metadata: Metadata = {
  title: "探す | 企業ガイダンス | Taskly",
  alternates: { canonical: "/search/" },
};

export default function Page() {
  return <SearchPage />;
}
