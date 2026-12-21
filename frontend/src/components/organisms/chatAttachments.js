export function readChatAttachment(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
export function isChatImage(file) {
  return ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)
    || /\.(png|jpe?g|gif|webp)$/i.test(file.name);
}

export const attachmentLimitMessage = 'Límite por adjunto: 16 MiB para imágenes y 2 MiB para otros archivos.';

export function fitsChatAttachmentLimit(file) {
  return file.size <= (isChatImage(file) ? 16 : 2) * 1024 * 1024;
}
