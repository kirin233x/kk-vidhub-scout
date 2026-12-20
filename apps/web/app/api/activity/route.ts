import { connection, NextResponse, type NextRequest } from "next/server";
import { getActivityView } from "../../../lib/activity-view";
import { ensureDemoSeeded, getWorkflowRepository, resolveGlobalWorkspace, UNAUTHENTICATED_ACCOUNT_ID } from "../../../lib/workflow-runtime";

export async function GET(request: NextRequest) {
  // Request-time only: keep this out of build-time prerender (it reads the DB).
  await connection();
  const repository = getWorkflowRepository();
  await ensureDemoSeeded(repository);
  const { accountId, connectedStorageId } = await resolveGlobalWorkspace(
    request.nextUrl.searchParams.get("w") ?? undefined,
  );
  if (accountId === UNAUTHENTICATED_ACCOUNT_ID) return NextResponse.json({ error: "请先登录。" }, { status: 401 });
  const view = await getActivityView({ repository, accountId, connectedStorageId });
  const ids = [...view.active.map(r=>r.runId), ...view.recentCompleted.map(r=>r.workflowRunId)];
  const traces = request.nextUrl.searchParams.has("trace")
    ? await repository.activityTrace?.(accountId, connectedStorageId, ids) : undefined;
  const offline115=(await repository.listConnectedStorages(accountId)).some(d=>
    d.provider==="pan115" && d.status==="frozen" && (!connectedStorageId || connectedStorageId===d.id));
  return NextResponse.json({...view,traces,offline115}, {headers:{"Cache-Control":"private, no-store"}});
}
