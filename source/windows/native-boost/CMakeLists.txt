cmake_minimum_required(VERSION 3.18)
cmake_policy(SET CMP0091 NEW)
project(TASL_Faithful_Boost LANGUAGES CXX)

# Identical placementLoss arithmetic from the ORIGINAL JavaScript Mode 4.
# The rest of the Mode 4 pipeline stays in its original source modules.
add_executable(mode4_score_exact mode4_score_exact.cpp)
set_target_properties(mode4_score_exact PROPERTIES CXX_STANDARD 17 CXX_STANDARD_REQUIRED ON)
if(MSVC)
  set_property(TARGET mode4_score_exact PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
  target_compile_options(mode4_score_exact PRIVATE /O2 /utf-8 /W3 /fp:precise)
else()
  target_compile_options(mode4_score_exact PRIVATE -O3 -Wall -Wextra)
endif()

# Native Windows TSL rasterizer (same glyph/layout as original TSL) feeding
# hardware NVENC H.264 when a supported NVIDIA GPU is really available.
if(WIN32)
  # Real native DirectCompute: D3D11 HLSL cs_5_0, no browser WebGPU.
  add_executable(mode4_directcompute mode4_directcompute.cpp)
  target_link_libraries(mode4_directcompute PRIVATE d3d11 dxgi d3dcompiler)
  set_target_properties(mode4_directcompute PROPERTIES CXX_STANDARD 17 CXX_STANDARD_REQUIRED ON)
  if(MSVC)
    set_property(TARGET mode4_directcompute PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
    target_compile_options(mode4_directcompute PRIVATE /O2 /utf-8 /W3 /fp:precise)
  endif()
  add_executable(tsl_render tsl_render_win.cpp)
  target_link_libraries(tsl_render PRIVATE gdi32 user32)
  set_target_properties(tsl_render PROPERTIES CXX_STANDARD 17 CXX_STANDARD_REQUIRED ON)
  if(MSVC)
    set_property(TARGET tsl_render PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
    target_compile_options(tsl_render PRIVATE /O2 /utf-8 /W3)
  endif()
endif()

if(WIN32)
 add_executable(fullgpu_layout fullgpu_layout.cpp)
 target_link_libraries(fullgpu_layout PRIVATE d3d11 dxgi d3dcompiler)
 set_target_properties(fullgpu_layout PROPERTIES CXX_STANDARD 17 CXX_STANDARD_REQUIRED ON)
 if(MSVC)
  set_property(TARGET fullgpu_layout PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
  target_compile_options(fullgpu_layout PRIVATE /O2 /utf-8 /W3 /fp:precise)
 endif()
endif()

if(WIN32)
 add_executable(fullgpu_contour fullgpu_contour.cpp)
 target_link_libraries(fullgpu_contour PRIVATE d3d11 dxgi d3dcompiler)
 set_target_properties(fullgpu_contour PROPERTIES CXX_STANDARD 17 CXX_STANDARD_REQUIRED ON)
 if(MSVC)
  set_property(TARGET fullgpu_contour PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
  target_compile_options(fullgpu_contour PRIVATE /O2 /utf-8 /W3 /fp:precise)
 endif()
endif()

if(WIN32)
 add_executable(tsl_render_gpu tsl_render_gpu.cpp)
 target_link_libraries(tsl_render_gpu PRIVATE d3d11 dxgi d3dcompiler gdi32 user32)
 set_target_properties(tsl_render_gpu PROPERTIES CXX_STANDARD 17 CXX_STANDARD_REQUIRED ON)
 if(MSVC)
  set_property(TARGET tsl_render_gpu PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
  target_compile_options(tsl_render_gpu PRIVATE /O2 /utf-8 /W3 /fp:precise)
 endif()
endif()

if(WIN32)
 add_executable(fullgpu_nms fullgpu_nms.cpp)
 target_compile_features(fullgpu_nms PRIVATE cxx_std_17)
 target_link_libraries(fullgpu_nms PRIVATE d3d11 dxgi d3dcompiler)
 if(MSVC)
  target_compile_options(fullgpu_nms PRIVATE /O2 /EHsc)
  set_property(TARGET fullgpu_nms PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
 endif()
endif()

if(WIN32)
 add_executable(native_modes native_modes.cpp)
 target_compile_features(native_modes PRIVATE cxx_std_17)
 target_link_libraries(native_modes PRIVATE d3d11 dxgi d3dcompiler)
 if(MSVC)
  target_compile_options(native_modes PRIVATE /O2 /utf-8 /W3 /fp:precise)
  set_property(TARGET native_modes PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
 endif()
endif()

# The exact same OTF is used by Canvas and each private GDI process.
if(WIN32)
 foreach(renderer tsl_render tsl_render_gpu)
  add_custom_command(TARGET ${renderer} POST_BUILD
   COMMAND ${CMAKE_COMMAND} -E make_directory "$<TARGET_FILE_DIR:${renderer}>/fonts"
   COMMAND ${CMAKE_COMMAND} -E copy_if_different
    "${CMAKE_CURRENT_SOURCE_DIR}/../public/fonts/NotoSansMonoCJKjp-Regular.otf"
    "$<TARGET_FILE_DIR:${renderer}>/fonts/NotoSansMonoCJKjp-Regular.otf"
   COMMAND ${CMAKE_COMMAND} -E copy_if_different
    "${CMAKE_CURRENT_SOURCE_DIR}/../public/fonts/OFL.txt"
    "$<TARGET_FILE_DIR:${renderer}>/fonts/OFL.txt")
 endforeach()
endif()

if(WIN32)
 add_executable(mode4_grid_gpu mode4_grid_gpu.cpp)
 target_compile_features(mode4_grid_gpu PRIVATE cxx_std_17)
 target_link_libraries(mode4_grid_gpu PRIVATE d3d11 dxgi d3dcompiler)
 if(MSVC)
  target_compile_options(mode4_grid_gpu PRIVATE /O2 /utf-8 /W3)
  set_property(TARGET mode4_grid_gpu PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
 endif()
endif()


if(WIN32)
 add_custom_command(TARGET mode4_grid_gpu POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_if_different
   "${CMAKE_CURRENT_SOURCE_DIR}/mode4_grid_gpu.hlsl"
   "$<TARGET_FILE_DIR:mode4_grid_gpu>/mode4_grid_gpu.hlsl")
 foreach(renderer tsl_render tsl_render_gpu)
  add_custom_command(TARGET ${renderer} POST_BUILD
   COMMAND ${CMAKE_COMMAND} -E copy_if_different
    "${CMAKE_CURRENT_SOURCE_DIR}/../public/mode4-atlas.bin"
    "$<TARGET_FILE_DIR:${renderer}>/mode4-atlas.bin"
   COMMAND ${CMAKE_COMMAND} -E copy_if_different
    "${CMAKE_CURRENT_SOURCE_DIR}/../public/mode4-atlas60.bin"
    "$<TARGET_FILE_DIR:${renderer}>/mode4-atlas60.bin")
 endforeach()
 enable_language(RC)
 add_executable(grid120_launcher WIN32 grid120_launcher.cpp public-version.rc)
 set_target_properties(grid120_launcher PROPERTIES OUTPUT_NAME TASL-PC-Boost)
 target_include_directories(grid120_launcher PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}")
 target_compile_features(grid120_launcher PRIVATE cxx_std_17)
endif()

# Public performance candidate: x64/SSE2 baseline, no AVX/FMA assumptions.
if(WIN32)
 add_executable(portable_engine portable_engine.cpp)
 target_compile_features(portable_engine PRIVATE cxx_std_17)
 target_link_libraries(portable_engine PRIVATE d3d11 dxgi d3dcompiler)
 if(MSVC)
  target_compile_options(portable_engine PRIVATE /O2 /utf-8 /W3 /fp:precise)
  set_property(TARGET portable_engine PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
 else()
  foreach(target portable_engine native_modes tsl_render tsl_render_gpu)
   target_compile_options(${target} PRIVATE -O3 -march=x86-64 -mtune=generic -mno-avx -mno-ssse3 -mno-sse4.1 -mno-sse4.2 -ffp-contract=off)
  endforeach()
 endif()
 foreach(pair "native_modes;native_modes.hlsl" "portable_engine;portable_match.hlsl" "tsl_render_gpu;tsl_render_gpu.hlsl")
  list(GET pair 0 target)
  list(GET pair 1 shader)
  add_custom_command(TARGET ${target} POST_BUILD
   COMMAND ${CMAKE_COMMAND} -E copy_if_different
    "${CMAKE_CURRENT_SOURCE_DIR}/${shader}" "$<TARGET_FILE_DIR:${target}>/${shader}")
 endforeach()
endif()

if(WIN32)
 add_executable(ultimate_small_engine ultimate_small_engine.cpp)
 target_compile_features(ultimate_small_engine PRIVATE cxx_std_17)
 target_link_libraries(ultimate_small_engine PRIVATE d3d11 dxgi d3dcompiler)
 if(MSVC)
  target_compile_options(ultimate_small_engine PRIVATE /O2 /utf-8 /fp:precise)
  set_property(TARGET ultimate_small_engine PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
 else()
  target_compile_options(ultimate_small_engine PRIVATE -O3 -march=x86-64 -mtune=generic -mno-avx -mno-ssse3 -mno-sse4.1 -mno-sse4.2 -ffp-contract=off)
  target_link_options(grid120_launcher PRIVATE -municode)
 endif()
 add_custom_command(TARGET ultimate_small_engine POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_if_different "${CMAKE_CURRENT_SOURCE_DIR}/ultimate_small_match.hlsl" "$<TARGET_FILE_DIR:ultimate_small_engine>/ultimate_small_match.hlsl")
 foreach(renderer tsl_render tsl_render_gpu)
  foreach(asset mode4-atlas30.bin mode4-atlas40.bin halftone-atlas16.bin halftone-atlas24.bin)
   add_custom_command(TARGET ${renderer} POST_BUILD COMMAND ${CMAKE_COMMAND} -E copy_if_different "${CMAKE_CURRENT_SOURCE_DIR}/../public/${asset}" "$<TARGET_FILE_DIR:${renderer}>/${asset}")
  endforeach()
 endforeach()
endif()
