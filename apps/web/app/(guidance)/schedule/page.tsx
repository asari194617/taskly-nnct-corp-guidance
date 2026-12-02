import type { Metadata } from "next";
import SchedulePage from "../../../components/guidance-pages/schedule";

export const metadata: Metadata = {
  title: "スケジュール | 企業ガイダンス | Taskly",
  alternates: { canonical: "/schedule/" },
};

export default function Page() {
  return <SchedulePage />;
}
