import type { ProtocolPluginManifest } from "@/domain/provider/protocol-manifest";
import rawBuiltinProtocols from "./protocols/builtin-protocols.json";

export const BUILTIN_PROTOCOL_PLUGINS = rawBuiltinProtocols as readonly ProtocolPluginManifest[];
