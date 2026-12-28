import { AdminSafetyQueue } from "../../../components/AdminSafetyQueue";
import { currentAdmin, currentToken } from "../../../lib/auth/server";
import { authService } from "../../../lib/auth/service";

export default async function SafetyPage() {
  await currentAdmin();
  return <AdminSafetyQueue initial={await authService().safetyFlags(await currentToken())} />;
}
