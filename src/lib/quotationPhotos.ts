export type QuotePhotoAttachment = {
  id: string;
  quotation_line_id: string;
  file_name: string;
  file_path: string;
  bucket_name: string;
  file_size?: number;
};

export function quotationLinePhoto(
  line: { id: string; image_url?: string },
  attachments: QuotePhotoAttachment[],
) {
  if (/^https?:\/\//i.test(line.image_url || "")) {
    return { url: line.image_url!, file: undefined };
  }
  const file = attachments.find(
    (entry) =>
      entry.quotation_line_id === line.id &&
      ["quotation-version-files", "quotation-attachments"].includes(entry.bucket_name) &&
      /\.(png|jpe?g|webp)$/i.test(entry.file_name),
  );
  return file ? { url: undefined, file } : null;
}

export function quotationAttachmentImageUrl(quotationId: string, versionId: string, fileId: string) {
  const query = new URLSearchParams({ version_id: versionId, file_id: fileId });
  return "/api/quotations/" + encodeURIComponent(quotationId) + "/files?" + query.toString();
}
