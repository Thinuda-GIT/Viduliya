/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "owner/name" of the GitHub repo; set by the release workflow. */
  readonly VITE_REPO?: string;
}
