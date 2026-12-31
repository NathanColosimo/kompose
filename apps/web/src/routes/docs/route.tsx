import { createFileRoute, Outlet } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useFumadocsLoader } from "fumadocs-core/source/client";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { RootProvider } from "fumadocs-ui/provider/tanstack";
import { source } from "@/lib/source";

const getPageTree = createServerFn().handler(async () => ({
  pageTree: await source.serializePageTree(source.getPageTree()),
}));

export const Route = createFileRoute("/docs")({
  component: Layout,
  loader: () => getPageTree(),
  staleTime: Number.POSITIVE_INFINITY,
});

// Fumadocs adds its docs context and navigation inside the root app providers.
function Layout() {
  const { pageTree } = useFumadocsLoader(Route.useLoaderData());
  return (
    <RootProvider>
      <DocsLayout
        nav={{
          // A plain link, so leaving the docs leaves their stylesheet too.
          title: (props) => (
            <a {...props} href="/">
              <span className="font-semibold">Kompose</span>
            </a>
          ),
        }}
        tree={pageTree}
      >
        <Outlet />
      </DocsLayout>
    </RootProvider>
  );
}
