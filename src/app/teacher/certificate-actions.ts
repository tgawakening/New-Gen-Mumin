"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canAwardWeeklyCertificates } from "@/lib/teacher/recognition-permissions";
import { getCurrentSession } from "@/lib/auth/session";
import { certificatePublicationErrorMessage, setCertificatePublication, hideAllWeeklyCertificates, certificateManagementErrorMessage, editWeeklyCertificate, deleteWeeklyCertificate } from "@/lib/community/certificate-publication";

export async function refreshCertificatePortals() {
  for (const path of ["/teacher", "/communications", "/parent", "/student", "/admin/rewards", "/certificates", "/parent-certificates", "/badges"]) revalidatePath(path, "layout");
}
export async function changeCertificatePublication(form: FormData) {
  const session = await getCurrentSession();
  if (!session || !canAwardWeeklyCertificates(session.user)) redirect("/auth/login");
  const parent = form.get("parent") === "true";
  const isPublic = form.get("isPublic") === "on";
  const portal = session.user.role === "COMMUNICATIONS" ? "/communications" : "/teacher";
  const destination = parent ? `${portal}/parent-recognition` : `${portal}/recognition?tab=certificate`;
  const separator = parent ? "?" : "&";
  try {
    await setCertificatePublication({ userId: session.user.id, awardId: String(form.get("awardId") || ""), parent, isPublic });
  } catch (error) {
    console.error("Certificate visibility update failed", error);
    redirect(destination + separator + "error=" + encodeURIComponent(certificatePublicationErrorMessage(error)));
  }
  await refreshCertificatePortals();
  redirect(destination + separator + "visibility=" + (isPublic ? "published" : "private"));
}
export async function hideWeeklyCertificates(form: FormData) {
  const session = await getCurrentSession();
  if (!session || !canAwardWeeklyCertificates(session.user)) redirect("/auth/login");
  if (form.get("confirmHide") !== "on") throw new Error("Confirm hiding existing weekly certificates.");
  await hideAllWeeklyCertificates(session.user.id);
  await refreshCertificatePortals();
  redirect(session.user.role === "COMMUNICATIONS" ? "/communications/recognition?tab=certificate" : "/teacher/recognition?tab=certificate");
}


export async function saveCertificateEdits(form: FormData) {
  const session = await getCurrentSession();
  if (!session || !canAwardWeeklyCertificates(session.user)) redirect("/auth/login");
  const parent = form.get("parent") === "true";
  const portal = session.user.role === "COMMUNICATIONS" ? "/communications" : "/teacher";
  const destination = parent ? `${portal}/parent-recognition?` : `${portal}/recognition?tab=certificate&`;
  try {
    await editWeeklyCertificate({
      userId: session.user.id,
      awardId: String(form.get("awardId") || ""),
      parent,
      recipientName: String(form.get("recipientName") || ""),
      evidence: String(form.get("evidence") || ""),
      featuredWeek: String(form.get("featuredWeek") || ""),
      certificateKind: String(form.get("certificateKind") || ""),
      groupName: String(form.get("groupName") || ""),
    });
  } catch (error) {
    console.error("Certificate edit failed", error);
    redirect(destination + "error=" + encodeURIComponent(certificateManagementErrorMessage(error)));
  }
  await refreshCertificatePortals();
  redirect(destination + "updated=1");
}

export async function removeWeeklyCertificate(form: FormData) {
  const session = await getCurrentSession();
  if (!session || !canAwardWeeklyCertificates(session.user)) redirect("/auth/login");
  const parent = form.get("parent") === "true";
  const portal = session.user.role === "COMMUNICATIONS" ? "/communications" : "/teacher";
  const destination = parent ? `${portal}/parent-recognition?` : `${portal}/recognition?tab=certificate&`;
  if (form.get("confirmDelete") !== "on") redirect(destination + "error=" + encodeURIComponent("Confirm permanent certificate deletion."));
  try {
    await deleteWeeklyCertificate({ userId: session.user.id, awardId: String(form.get("awardId") || ""), parent });
  } catch (error) {
    console.error("Certificate deletion failed", error);
    redirect(destination + "error=" + encodeURIComponent(certificateManagementErrorMessage(error)));
  }
  await refreshCertificatePortals();
  redirect(destination + "removed=1");
}
