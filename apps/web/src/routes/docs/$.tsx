import { createFileRoute, notFound } from "@tanstack/react-router";
import { Step, Steps } from "fumadocs-ui/components/steps";
import { Tab, Tabs } from "fumadocs-ui/components/tabs";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from "fumadocs-ui/layouts/docs/page";
import defaultMdxComponents from "fumadocs-ui/mdx";
import { use } from "react";
import { docsClient } from "@/lib/source";

export const Route = createFileRoute("/docs/$")({
  component: Page,
  // Reads the page's own file, so moving between pages needs no server.
  loader: async ({ params }) => {
    const path = `${params._splat || "index"}.mdx`;
    const page = await docsClient.getPage(path)?.load();
    if (!page) {
      throw notFound();
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- typed as any, and our own files
    const { description, title } = page._exports.frontmatter as {
      description: string;
      title: string;
    };
    return { description, path, title };
  },
  head: ({ loaderData }) => ({
    meta: loaderData && [
      { title: loaderData.title },
      { content: loaderData.description, name: "description" },
    ],
  }),
});

/** What a page may use besides Markdown, such as `<Steps>`. */
const components = { ...defaultMdxComponents, Step, Steps, Tab, Tabs };

function Page() {
  const { description, path, title } = Route.useLoaderData();
  const page = docsClient.getPage(path);
  if (!page) {
    throw notFound();
  }
  const { body: MDX, toc } = use(page.load());

  return (
    <DocsPage footer={{ className: "docs-pagination" }} toc={toc}>
      <DocsTitle>{title}</DocsTitle>
      <DocsDescription>{description}</DocsDescription>
      <DocsBody>
        <MDX components={components} />
      </DocsBody>
    </DocsPage>
  );
}
