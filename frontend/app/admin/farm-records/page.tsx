import { DashboardShell } from "@/components/DashboardShell";
import { AdminFarmRecords } from "@/components/farm/AdminFarmRecords";

export const metadata = { title: "Farm records" };

export default function Page() {
  return (
    <DashboardShell>
      <AdminFarmRecords />
    </DashboardShell>
  );
}
