import type { Metadata } from "next";
import MapPage from "../../../components/guidance-pages/map";

export const metadata: Metadata = {
  title: "会場マップ | 企業ガイダンス | Taskly",
  alternates: { canonical: "/map/" },
};

export default function Page() {
  return <MapPage />;
}
