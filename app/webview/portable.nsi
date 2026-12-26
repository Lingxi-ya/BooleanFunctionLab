Unicode true
RequestExecutionLevel user
SilentInstall silent
AutoCloseWindow true
SetCompressor /SOLID lzma
SetCompressorDictSize 16
Name "Boolean Function Lab"
Icon "..\build\icon.ico"
OutFile "${OUTPUT}"
Section
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\lab"
  File /r "${STAGE}\*"
  ExecWait '"$PLUGINSDIR\lab\BooleanFunctionLab.exe"' $0
  SetErrorLevel $0
SectionEnd
