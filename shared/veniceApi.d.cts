export declare const veniceDefaultBaseUrl: string;

export declare function veniceModelEntries(result: unknown): unknown[];

export declare function veniceNormalizedModel(model: unknown): import('./providerModels.cjs').VeniceModelInfo | null;

/** Joins the connection's base URL (or Venice's own) with an API route. */
export declare function veniceEndpoint(connection: { baseUrl?: string }, route: string): string;

export declare function veniceChatBody(request: unknown, stream?: boolean): Record<string, unknown>;

export declare function veniceResponseText(result: unknown): string;
