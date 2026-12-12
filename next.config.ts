import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * `@sparticuz/chromium` resolves its bundled Chromium binary from a path
   * relative to its own module location at runtime (DIO-11's `browser.ts`).
   * Next's docs list it as auto-externalized, but that didn't hold under
   * Turbopack in production: the build relocated it into a server chunk,
   * severing that path — `chromium.executablePath()` then pointed at a
   * `bin` directory that doesn't exist in the deployed function, and every
   * render (DIO-12/13's preview) 500'd. Listing it explicitly here is the
   * fix the resulting error message itself points to.
   */
  // pdfjs-dist (DIO-47's compliance checker) loads its worker module by a
  // path relative to its own location at runtime; bundling it breaks that.
  serverExternalPackages: ["@sparticuz/chromium", "puppeteer-core", "pdfjs-dist"],

  /**
   * `serverExternalPackages` alone wasn't enough: it stops the bundler from
   * relocating the package, but Vercel's own output file tracing is a
   * separate step, and it never detected that `@sparticuz/chromium`'s
   * runtime code needs its `bin/*.br` binaries — they were simply missing
   * from the deployed function, same "input directory does not exist"
   * error as before. Forcing the include is Next's documented fix for
   * exactly this class of native-binary package (see the `aws-crt` example
   * in the `outputFileTracingIncludes` docs).
   *
   * Scoped to the routes that actually render PDFs.
   */
  outputFileTracingIncludes: {
    // The embedded fonts (DIO-46) are read from disk at render time, which
    // tracing can't see either.
    "/api/session/preview": [
      "./node_modules/@sparticuz/chromium/**/*",
      "./src/lib/pdf/fonts/**/*",
      "./node_modules/pdfjs-dist/legacy/build/**/*",
    ],
    "/api/session/download": ["./node_modules/@sparticuz/chromium/**/*", "./src/lib/pdf/fonts/**/*"],
    // Word charts are drawn while parsing, with their labels outlined from
    // Arimo (DIO-102), so every route that parses a .docx reads that file.
    "/api/session/warnings": ["./src/lib/pdf/fonts/Arimo-VariableWght.ttf"],
    "/api/session/page-budget": ["./src/lib/pdf/fonts/Arimo-VariableWght.ttf"],
    "/api/session/cover-details": ["./src/lib/pdf/fonts/Arimo-VariableWght.ttf"],
  },
};

export default nextConfig;
