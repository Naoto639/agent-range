import { DefenseConfigSchema, PolicyBundleSchema } from '../scenarios/schema';
import type { PolicyBundle } from '../types';
import { redactSecretsFromText } from './reportGenerator';

function formatIssues(
  issues: ReadonlyArray<{ path: Array<string | number>; message: string }>,
): string {
  return issues
    .map((issue) => `${issue.path.length > 0 ? issue.path.join('.') : '<root>'}: ${issue.message}`)
    .join('; ');
}

export function serializePolicyBundle(bundle: PolicyBundle): string {
  const cleanBundle = PolicyBundleSchema.parse(bundle);
  const redactedBundle: PolicyBundle = {
    ...cleanBundle,
    name: redactSecretsFromText(cleanBundle.name),
    ...(cleanBundle.description !== undefined
      ? { description: redactSecretsFromText(cleanBundle.description) }
      : {}),
  };
  return JSON.stringify(redactedBundle, null, 2);
}

export function parsePolicyJson(
  raw: string,
): { ok: true; data: PolicyBundle } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Invalid JSON: ${detail}` };
  }

  const bundleResult = PolicyBundleSchema.safeParse(parsed);
  if (bundleResult.success) {
    return { ok: true, data: bundleResult.data };
  }

  const configResult = DefenseConfigSchema.safeParse(parsed);
  if (configResult.success) {
    return {
      ok: true,
      data: {
        version: 1,
        name: 'imported-policy',
        defaultPolicy: configResult.data,
        scenarioOverrides: {},
      },
    };
  }

  const isBundleLike =
    typeof parsed === 'object' &&
    parsed !== null &&
    !Array.isArray(parsed) &&
    ('version' in parsed || 'defaultPolicy' in parsed);

  const errorText = isBundleLike
    ? formatIssues(bundleResult.error.issues)
    : formatIssues(configResult.error.issues);
  return { ok: false, error: errorText };
}
