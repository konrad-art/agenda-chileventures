import { metadataCorsOptionsRequestHandler } from 'mcp-handler'
import { protectedResourceMetadata } from '@/lib/mcp/resource'

export const GET = protectedResourceMetadata
export const OPTIONS = metadataCorsOptionsRequestHandler()
