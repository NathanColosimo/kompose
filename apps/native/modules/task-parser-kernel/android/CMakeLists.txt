cmake_minimum_required(VERSION 3.22)
project(TaskParserKernel C)

add_library(task-parser-kernel SHARED src/main/cpp/kernel.c)
# Not the build type's flags: a debug build's -O0 is 50 times slower.
target_compile_options(task-parser-kernel PRIVATE -O3 -fno-math-errno)
if(ANDROID_ABI STREQUAL "x86_64")
  target_include_directories(task-parser-kernel PRIVATE src/main/cpp/x86_64)
endif()
