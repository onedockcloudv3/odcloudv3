# OneDock Windows Cloud Files provider

This native helper uses the Windows Cloud Files API (CldApi) to register/unregister the OneDock sync root and create cloud placeholders from a UTF-8 TSV manifest.

Build with the Windows 10/11 SDK and MSVC:

```powershell
cl /nologo /std:c++17 /EHsc /W4 cloud-files-provider.cpp /link CldApi.lib /out:onedock-cloud-provider.exe
```

Manifest rows are `D<TAB>name<TAB>opaque-identity<TAB>0` for directories and `F<TAB>name<TAB>opaque-identity<TAB>size-bytes` for files. Names are root-level single path components. File identity is opaque provider metadata, not a credential.

The helper deliberately does not claim to implement hydration callbacks. Registration and placeholder creation are the native foundation; opening placeholders for content still requires a connected provider callback implementation and Windows integration testing.
