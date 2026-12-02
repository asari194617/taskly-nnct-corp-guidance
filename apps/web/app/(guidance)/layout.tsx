import type { ReactNode } from "react";
import GuidanceLayout from "../../components/guidance-layout";

export default function Layout({ children }: { children: ReactNode }) {
  return <GuidanceLayout>{children}</GuidanceLayout>;
}
