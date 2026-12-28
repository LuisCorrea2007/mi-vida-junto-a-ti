export type PublicBuildConfig = Partial<
  Record<"VITE_SUPABASE_URL" | "VITE_SUPABASE_PUBLISHABLE_KEY" | "VITE_SUPABASE_PROJECT_ID", string>
>;
export function appRelease(root: string, publicConfig?: PublicBuildConfig): string;
