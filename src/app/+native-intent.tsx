/** The Share menu opens Utopia with `utopia://dataUrl=utopiaShareKey`; land on home and let ShareRoot route it to /share. */
export const redirectSystemPath = ({ path }: { path: string }) => (path.includes("dataUrl=") ? "/" : path);
