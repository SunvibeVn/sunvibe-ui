import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

type AnyProps = { children?: ReactNode };

const isAsyncComponent = (type: unknown): type is (props: AnyProps) => Promise<ReactNode> =>
  typeof type === "function" && type.constructor.name === "AsyncFunction";

/**
 * Awaits the async Server Components of a page's tree (the pages of `(auth)` read `searchParams` in a section under
 * Suspense), so the result renders in jsdom like the HTML Next sends. Client components stay as elements.
 */
export async function resolveServerTree(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(Children.toArray(node).map((child) => resolveServerTree(child)));
  if (!isValidElement(node)) return node;
  const element = node as ReactElement<AnyProps>;
  if (isAsyncComponent(element.type)) return resolveServerTree(await element.type(element.props));
  if (element.props.children === undefined) return element;
  return cloneElement(element, undefined, await resolveServerTree(element.props.children));
}
