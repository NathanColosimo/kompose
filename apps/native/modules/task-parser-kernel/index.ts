import { requireOptionalNativeModule } from "expo";
import type { NativeKernel } from "./kernel";
import { createKernel } from "./kernel";

const native = requireOptionalNativeModule<NativeKernel>("TaskParserKernel");

/**
 * The task parser's kernel on `ios/TaskParserKernelModule.swift`. Null on
 * Android, and in a binary built before the module existed.
 */
export default native && createKernel(native);
