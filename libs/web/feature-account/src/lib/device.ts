/**
 * FR-01-014: a short device label from a User-Agent, e.g. Chrome on Windows.
 * Names of browsers and systems are proper nouns, so they are not translated.
 */
export function describeDevice(
  userAgent: string | null,
): { navegador: string; sistema: string } | null {
  if (!userAgent) return null;
  const ua = userAgent;
  const navegador = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\/|CriOS\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null;
  const sistema = /Windows/.test(ua)
    ? 'Windows'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  if (!navegador || !sistema) return null;
  return { navegador, sistema };
}
