import Link from "next/link";
import Markdown from "react-markdown";
import type { Nodes, PhrasingContent, Root } from "mdast";
import { useLanguage } from "../LanguageProvider";

const APP_PATH = /(?<![\w/:])(\/[a-z][\w\-/#]*)/g;
const PAGE_LABELS: Record<string, [string, string]> = {
  "/disease/admin/agrovets": ["Manage agrovets", "Simamia agrovets"],
  "/disease/admin/agrovet_drugs": ["Drug and disease listings", "Orodha ya dawa na magonjwa"],
  "/agrovets/mine": ["My agrovet drugs", "Dawa za agrovet yangu"],
};

/** Keep bare paths in older saved replies clickable without changing Markdown link destinations. */
function remarkAppPaths() {
  return (tree: Root) => {
    function visit(node: Nodes) {
      if (!("children" in node) || node.type === "link" || node.type === "linkReference") return;
      node.children = node.children.flatMap((child): typeof node.children => {
        if (child.type !== "text") {
          visit(child);
          return [child];
        }
        const parts: PhrasingContent[] = [];
        let offset = 0;
        for (const match of child.value.matchAll(APP_PATH)) {
          parts.push({ type: "text", value: child.value.slice(offset, match.index) });
          parts.push({ type: "link", url: match[0], children: [{ type: "text", value: match[0] }] });
          offset = match.index + match[0].length;
        }
        if (!parts.length) return [child];
        parts.push({ type: "text", value: child.value.slice(offset) });
        return parts;
      });
    }
    visit(tree);
  };
}

export function MarkdownAnswer({ content, onNavigate }: { content: string; onNavigate: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="mkulima-markdown">
      <Markdown skipHtml remarkPlugins={[remarkAppPaths]} components={{
        a: ({ href, children }) => {
          if (!href) return <>{children}</>;
          if (href.startsWith("/") && !href.startsWith("//")) {
            const label = typeof children === "string" && children === href
              ? PAGE_LABELS[href] ? t(...PAGE_LABELS[href]) : href.split("/").filter(Boolean).pop()?.replace(/[-_]/g, " ") || t("Home")
              : children;
            return <Link href={href} className="mkulima-link" onClick={onNavigate}>{label}</Link>;
          }
          return <a href={href} className="mkulima-link" rel="noopener noreferrer">{children}</a>;
        },
        // Answers are text and citations; do not load images embedded in generated Markdown.
        img: ({ alt }) => <>{alt}</>,
      }}>{content}</Markdown>
    </div>
  );
}
