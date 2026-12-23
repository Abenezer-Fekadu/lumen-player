export function download(name: string, content: Blob) {
  const a = document.createElement('a'), url = URL.createObjectURL(content);
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
