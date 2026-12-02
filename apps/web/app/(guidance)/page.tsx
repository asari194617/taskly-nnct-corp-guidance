import type { Metadata } from "next";
import HomePage from "../../components/guidance-pages/home";

export const metadata: Metadata = {
  title: "ホーム | 企業ガイダンス | Taskly",
};

export default function Page() {
  return <HomePage />;
}
