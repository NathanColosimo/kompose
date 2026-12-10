// The task parser's kernel is shared with the web, which compiles the same
// file to WebAssembly. Including it here checks it against kernel.h.
#include "kernel.h"
#include "../../../../../packages/task-parser/src/model/kernel.c"
