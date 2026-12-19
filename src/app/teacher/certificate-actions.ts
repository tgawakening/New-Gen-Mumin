"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canAwardWeeklyCertificates, canManageWeeklyCertificates } from "@/lib/teacher/recognition-permissions";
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


function managementDestination(role: string, parent: boolean) {
  if (role === "ADMIN") return "/admin/rewards/history?tab=recognition&";
  const portal = role === "COMMUNICATIONS" ? "/communications" : "/teacher";
  return parent ? `${portal}/parent-recognition?` : `${portal}/recognition?tab=certificate&`;
}

function certificatePreviewPath(parent: boolean, code: string) {
  return `${parent ? "/parent-certificates" : "/certificates"}/${encodeURIComponent(code)}`;
}

export async function saveCertificateEdits(form: FormData) {
  const session = await getCurrentSession();
  if (!session || !canManageWeeklyCertificates(session.user)) redirect("/auth/login");
  const parent = form.get("parent") === "true";
  const destination = managementDestination(session.user.role, parent);
  const previewCode = String(form.get("previewCode") || "");
  const errorDestination = previewCode ? certificatePreviewPath(parent, previewCode) + "?manage=edit&" : destination;
  let edited;
  try {
    edited = await editWeeklyCertificate({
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
    redirect(errorDestination + "error=" + encodeURIComponent(certificateManagementErrorMessage(error)) + (previewCode ? "#certificate-management" : ""));
  }
  await refreshCertificatePortals();
  revalidatePath("/admin/rewards/history");
  revalidatePath(certificatePreviewPath(parent, edited.certificateCode));
  redirect(previewCode ? certificatePreviewPath(parent, edited.certificateCode) + "?updated=1" : destination + "updated=1");
}

export async function removeWeeklyCertificate(form: FormData) {
  const session = await getCurrentSession();
  if (!session || !canManageWeeklyCertificates(session.user)) redirect("/auth/login");
  const parent = form.get("parent") === "true";
  const destination = managementDestination(session.user.role, parent);
  const previewCode = String(form.get("previewCode") || "");
  const errorDestination = previewCode ? certificatePreviewPath(parent, previewCode) + "?manage=delete&" : destination;
  const errorSuffix = previewCode ? "#certificate-management" : "";
  if (form.get("confirmDelete") !== "on") redirect(errorDestination + "error=" + encodeURIComponent("Confirm permanent certificate deletion.") + errorSuffix);
  try {
    await deleteWeeklyCertificate({ userId: session.user.id, awardId: String(form.get("awardId") || ""), parent });
  } catch (error) {
    console.error("Certificate deletion failed", error);
    redirect(errorDestination + "error=" + encodeURIComponent(certificateManagementErrorMessage(error)) + errorSuffix);
  }
  await refreshCertificatePortals();
  revalidatePath("/admin/rewards/history");
  if (previewCode) revalidatePath(certificatePreviewPath(parent, previewCode));
  redirect(destination + "removed=1");
}
