import { DashboardShell } from "@/components/DashboardShell";
import { MkulimaKnowledge } from "@/components/mkulima/MkulimaKnowledge";

export const metadata = { title: "Mkulima AI knowledge" };

export default function Page() {
  return (
    <DashboardShell>
      <MkulimaKnowledge />
    </DashboardShell>
  );
}
