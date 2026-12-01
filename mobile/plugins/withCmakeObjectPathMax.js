// Expo config plugin: lets the Android C++ build work on Windows despite the 260-character path limit.
//
// Some libraries (e.g. react-native-gesture-handler's codegen) produce CMake object files whose
// full path is ~320 characters, which Ninja on Windows cannot create. CMake shortens long object
// paths with a hash when they exceed CMAKE_OBJECT_PATH_MAX, but for Android targets that limit
// defaults to 1000. Lowering it makes CMake hash the long paths. It doesn't affect the compiled code.
//
// Why 255: the hashed name is "<object dir>/<32-char md5>/<file>.cpp.o". With the build staged at
// %USERPROFILE%\bwb that is ~246-251 characters; CMake only hashes if the result fits under the
// max, and Ninja's hard limit is 259. 255 leaves room for the hash while staying under 259.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '-DCMAKE_OBJECT_PATH_MAX';

module.exports = function withCmakeObjectPathMax(config, { max = 255 } = {}) {
  return withAppBuildGradle(config, (mod) => {
    const gradle = mod.modResults.contents;
    if (gradle.includes(MARKER)) {
      // Already injected by an earlier prebuild: just keep the value current.
      mod.modResults.contents = gradle.replace(new RegExp(`${MARKER}=\\d+`), `${MARKER}=${max}`);
      return mod;
    }
    if (!/defaultConfig\s*\{/.test(gradle)) {
      throw new Error('withCmakeObjectPathMax: defaultConfig block not found in app/build.gradle');
    }
    mod.modResults.contents = gradle.replace(
      /defaultConfig\s*\{/,
      (match) =>
        `${match}\n        externalNativeBuild {\n            cmake {\n                arguments "${MARKER}=${max}"\n            }\n        }`,
    );
    return mod;
  });
};
