// lib/mcp/resource.ts
// Constantes y helpers compartidos del recurso MCP (RFC 9728).

import { getPublicOrigin, protectedResourceHandler } from 'mcp-handler'

export const SUPABASE_AUTH_ISSUER = 'https://dewvghsgsdhaggesvkhx.supabase.co/auth/v1'
export const MCP_PATH = '/mcp'
// Forma "path-inserted" de RFC 9728 para el recurso `<origin>/mcp`.
export const RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource/mcp'

// El recurso es siempre `<origin público>/mcp`, sea cual sea la ruta de metadata
// que se pidió, para que funcione igual en preview y en prod.
export function protectedResourceMetadata(req: Request): Response {
  return protectedResourceHandler({
    authServerUrls: [SUPABASE_AUTH_ISSUER],
    resourceUrl: `${getPublicOrigin(req)}${MCP_PATH}`,
  })(req)
}
