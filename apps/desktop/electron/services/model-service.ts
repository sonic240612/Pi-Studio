import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { ModelOption, PromptResult, ProviderAuthRow } from "@pi-studio/shared";
import { agentModelsPath, agentSettingsPath } from "../constants/paths.js";
import { readJsonFile } from "../utils/json-store.js";
import { loadPiSdk, type PiSdk } from "./pi-sdk.js";

/**
 * Owns ModelRuntime lifecycle, model resolution/listing, default model lookup,
 * and provider authentication (login/logout/status).
 */
export class ModelService {
  private runtime: ModelRuntime | null = null;

  private sdk(): Promise<PiSdk> {
    return loadPiSdk();
  }

  async getRuntime(): Promise<ModelRuntime> {
    if (!this.runtime) {
      const sdk = await this.sdk();
      this.runtime = await sdk.ModelRuntime.create();
    }
    return this.runtime;
  }

  async resolveModel(modelSpec?: string) {
    if (!modelSpec) return undefined;
    const slash = modelSpec.indexOf("/");
    if (slash <= 0) return undefined;
    const runtime = await this.getRuntime();
    return runtime.getModel(modelSpec.slice(0, slash), modelSpec.slice(slash + 1));
  }

  /** The user's settings.json default (defaultProvider/defaultModel), if both set. */
  async getDefaultModelSpec(): Promise<string | undefined> {
    const sdk = await this.sdk();
    const json = await readJsonFile<{ defaultProvider?: unknown; defaultModel?: unknown }>(
      agentSettingsPath(sdk.getAgentDir()),
      {},
    );
    if (
      typeof json.defaultProvider === "string" &&
      typeof json.defaultModel === "string" &&
      json.defaultProvider &&
      json.defaultModel
    ) {
      return `${json.defaultProvider}/${json.defaultModel}`;
    }
    return undefined;
  }

  async listModels(): Promise<ModelOption[]> {
    const sdk = await this.sdk();
    const runtime = await this.getRuntime();
    const modelsJson = await readJsonFile<{ providers?: Record<string, unknown> }>(
      agentModelsPath(sdk.getAgentDir()),
      {},
    );
    const customProviders = new Set(Object.keys(modelsJson.providers ?? {}));
    const models = runtime.getAllModels();
    return [
      ...models.filter((model) => customProviders.has(model.provider)),
      ...models.filter((model) => !customProviders.has(model.provider)),
    ].map((model) => ({
      providerId: model.provider,
      modelId: model.id,
      name: `${model.provider}/${model.id}`,
    }));
  }

  /** Provider auth status rows (pi CLI /login parity). */
  async authProviders(): Promise<ProviderAuthRow[]> {
    const sdk = await this.sdk();
    const runtime = await this.getRuntime();
    return Promise.all(
      runtime.getProviders().map(async (provider) => {
        const credential = sdk.readStoredCredential(provider.id);
        const auth = await runtime.checkAuth(provider.id).catch(() => undefined);
        return {
          id: provider.id,
          name: provider.name ?? provider.id,
          connected: Boolean(auth) || Boolean(credential),
          kind: auth?.type ?? credential?.type,
        };
      }),
    );
  }

  async authSetApiKey(providerId: string, key: string): Promise<PromptResult> {
    try {
      const runtime = await this.getRuntime();
      await runtime.login(providerId, "api_key", {
        prompt: async (p: { type?: string; options?: Array<{ id?: string; label?: string }> }) => {
          if (p.type === "select") {
            const options = p.options ?? [];
            const pick = options.find((o) => /api/i.test(o.id ?? "") || /키|key/i.test(o.label ?? ""));
            return pick?.id ?? options[0]?.id ?? "";
          }
          return key;
        },
        notify: () => {},
      } as Parameters<ModelRuntime["login"]>[2]);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async authLogout(providerId: string): Promise<PromptResult> {
    try {
      const runtime = await this.getRuntime();
      await runtime.logout(providerId);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
