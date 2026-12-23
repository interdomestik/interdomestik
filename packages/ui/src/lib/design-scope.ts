const SCOPE = 'data-wp18-theme';

/** The scope attribute of a portalled part, so that its overlay wears the same design. */
export function designScope(props: object): { readonly [SCOPE]?: string } {
  const value: unknown = Reflect.get(props, SCOPE);
  return typeof value === 'string' ? { [SCOPE]: value } : {};
}
