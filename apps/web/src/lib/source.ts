import { loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";

const docs = defineDocs({
  dir: "content/docs",
});

/** The pages' content, for code that also runs in the browser. */
export const docsClient = docs.client();

export const source = loader({
  baseUrl: "/docs",
  source: docs.toFumadocsSource(),
});
