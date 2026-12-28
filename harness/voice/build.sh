#!/bin/sh
# Builds the stand-in speech libraries into a lab: harness/voice/build.sh LAB. Start both servers after it, with the environment in $L/env.voice (see voice-hear.mjs).
cd "$(dirname "$0")"; W=$(sed -n 's/^W=//p' ../lab.sh); L=$W/run/labs/$1; mkdir -p $L/native; cd $L/native || exit 1
if [ "$(uname)" = Linux ]; then
  rm -rf real; cp -R $W/ref/app/node_modules/@transcribe-cpp/linux-arm64-cpu-vulkan real
  cc -shared -fPIC -D_GNU_SOURCE -O1 -w -Wl,--no-as-needed -Wl,-rpath,$L/native/real -o libtranscribe.so "$OLDPWD/transcribe.c" $L/native/real/libtranscribe.so -lm || exit 1
  cc -shared -fPIC -D_GNU_SOURCE -O1 -w -DDIR="\"$L/native\"" -o libaudiocpp.so "$OLDPWD/audiocpp.c" -lm || exit 1
  touch mode say; ls -l $L/native/*.so; exit
fi
rm -rf real; cp -R $W/ref/app/node_modules/@transcribe-cpp/darwin-arm64-metal real
install_name_tool -id @loader_path/real/libtranscribe.dylib real/libtranscribe.dylib 2>/dev/null; codesign -f -s - real/libtranscribe.dylib 2>/dev/null
cc -dynamiclib -O1 -w -o libtranscribe.dylib "$OLDPWD/transcribe.c" -install_name @rpath/libtranscribe.dylib -Wl,-reexport_library,real/libtranscribe.dylib || exit 1
touch mode; ls -l $L/native/libtranscribe.dylib
cc -dynamiclib -O1 -w -DDIR="\"$L/native\"" -o libaudiocpp.dylib "$OLDPWD/audiocpp.c" || exit 1
touch say; ls -l $L/native/libaudiocpp.dylib
