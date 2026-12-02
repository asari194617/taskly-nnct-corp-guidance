import type { Metadata } from "next";
import FavoritesPage from "../../../components/guidance-pages/favorites";

export const metadata: Metadata = {
  title: "気になる | 企業ガイダンス | Taskly",
  alternates: { canonical: "/favorites/" },
};

export default function Page() {
  return <FavoritesPage />;
}
