import { ExternalLink } from "lucide-react";

export function MimoConsoleLink() {
  return (
    <a className="button ghost mimo-console-link" href="https://mimo.mi.com/platform/console/api-keys" target="_blank" rel="noopener noreferrer">
      <ExternalLink size={14} aria-hidden="true" />前往 MiMo 控制台
    </a>
  );
}
