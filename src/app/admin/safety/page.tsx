import { AdminReportQueue } from "../../../components/AdminReportQueue";
import { AdminSafetyQueue } from "../../../components/AdminSafetyQueue";
import { currentAdmin, currentToken } from "../../../lib/auth/server";
import { authService } from "../../../lib/auth/service";

export default async function SafetyPage() {
  await currentAdmin();
  const token = await currentToken();
  const service = authService();
  return (
    <div className="space-y-10">
      <AdminReportQueue initial={await service.safetyReports(token)} />
      <AdminSafetyQueue initial={await service.safetyFlags(token)} />
    </div>
  );
}
