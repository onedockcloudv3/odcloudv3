#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winternl.h>
#include <winhttp.h>
#include <cfapi.h>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <vector>
#include <memory>
#include <algorithm>
#include <thread>

#pragma comment(lib, "CldApi.lib")
#pragma comment(lib, "Winhttp.lib")

namespace fs = std::filesystem;
static const GUID PROVIDER_ID = {0x7d23b8a1,0x2f14,0x4e3c,{0x91,0x6a,0x4d,0x4f,0x4e,0x45,0x44,0x4b}};
static const wchar_t* PROVIDER_NAME = L"OneDock";
static const DWORD PROVIDER_VERSION = 1;
static std::wstring g_root;
static std::wstring g_token;
static CF_CONNECTION_KEY g_connection{};
static HANDLE g_stop = nullptr;

static int fail(const wchar_t* action, HRESULT hr) {
  std::wcerr << action << L" failed: 0x" << std::hex << static_cast<unsigned long>(hr) << L"\n";
  return 1;
}
static std::wstring widen(const std::string& value) {
  if (value.empty()) return {};
  int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), (int)value.size(), nullptr, 0);
  if (!size) return {};
  std::wstring result(size, L'\0');
  MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), (int)value.size(), result.data(), size);
  return result;
}
static std::string narrow(const std::wstring& value) {
  if (value.empty()) return {};
  int size=WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,value.data(),(int)value.size(),nullptr,0,nullptr,nullptr);
  if(!size)return {};
  std::string result(size,'\0'); WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,value.data(),(int)value.size(),result.data(),size,nullptr,nullptr); return result;
}
static std::wstring jsonString(const std::wstring& json, const std::wstring& key) {
  const std::wstring needle=L"\""+key+L"\"";
  size_t p=json.find(needle); if(p==std::wstring::npos)return {};
  p=json.find(L':',p+needle.size()); if(p==std::wstring::npos)return {};
  p=json.find(L'"',p+1); if(p==std::wstring::npos)return {};
  std::wstring out; bool escape=false;
  for(++p;p<json.size();++p){wchar_t c=json[p];if(escape){if(c==L'"'||c==L'\\'||c==L'/')out+=c;else if(c==L'n')out+=L'\n';else if(c==L'r')out+=L'\r';else if(c==L't')out+=L'\t';else return {};escape=false;}else if(c==L'\\')escape=true;else if(c==L'"')return out;else out+=c;}
  return {};
}
static std::wstring urlEncode(const std::wstring& input) {
  static const wchar_t hex[]=L"0123456789ABCDEF"; std::wstring out;
  for(unsigned char c: narrow(input)){if((c>='a'&&c<='z')||(c>='A'&&c<='Z')||(c>='0'&&c<='9')||c=='-'||c=='_'||c=='.'||c=='~')out+=(wchar_t)c;else{out+=L'%';out+=hex[c>>4];out+=hex[c&15];}}
  return out;
}
struct HInternet { HINTERNET h{}; ~HInternet(){if(h)WinHttpCloseHandle(h);} };
static bool httpGet(const std::wstring& url,const std::wstring& headers,const std::wstring& range,std::vector<BYTE>& body,DWORD& status) {
  URL_COMPONENTS parts{}; parts.dwStructSize=sizeof(parts); parts.dwSchemeLength=(DWORD)-1;parts.dwHostNameLength=(DWORD)-1;parts.dwUrlPathLength=(DWORD)-1;parts.dwExtraInfoLength=(DWORD)-1;
  if(!WinHttpCrackUrl(url.c_str(),0,0,&parts))return false;
  std::wstring host(parts.lpszHostName,parts.dwHostNameLength), path(parts.lpszUrlPath,parts.dwUrlPathLength);
  if(parts.dwExtraInfoLength)path.append(parts.lpszExtraInfo,parts.dwExtraInfoLength);
  HInternet session{WinHttpOpen(L"OneDock-CloudFiles/1.0",WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,WINHTTP_NO_PROXY_NAME,WINHTTP_NO_PROXY_BYPASS,0)};
  if(!session.h)return false;
  HInternet connect{WinHttpConnect(session.h,host.c_str(),parts.nPort,0)};if(!connect.h)return false;
  HInternet request{WinHttpOpenRequest(connect.h,L"GET",path.c_str(),nullptr,WINHTTP_NO_REFERER,WINHTTP_DEFAULT_ACCEPT_TYPES,(parts.nScheme==INTERNET_SCHEME_HTTPS)?WINHTTP_FLAG_SECURE:0)};
  if(!request.h)return false;
  if(!headers.empty()&&!WinHttpAddRequestHeaders(request.h,headers.c_str(),(DWORD)-1,WINHTTP_ADDREQ_FLAG_ADD|WINHTTP_ADDREQ_FLAG_REPLACE))return false;
  if(!range.empty()&&!WinHttpAddRequestHeaders(request.h,range.c_str(),(DWORD)-1,WINHTTP_ADDREQ_FLAG_ADD|WINHTTP_ADDREQ_FLAG_REPLACE))return false;
  if(!WinHttpSendRequest(request.h,WINHTTP_NO_ADDITIONAL_HEADERS,0,WINHTTP_NO_REQUEST_DATA,0,0,0)||!WinHttpReceiveResponse(request.h,nullptr))return false;
  DWORD size=sizeof(status);if(!WinHttpQueryHeaders(request.h,WINHTTP_QUERY_STATUS_CODE|WINHTTP_QUERY_FLAG_NUMBER,WINHTTP_HEADER_NAME_BY_INDEX,&status,&size,WINHTTP_NO_HEADER_INDEX))return false;
  for(;;){DWORD available=0;if(!WinHttpQueryDataAvailable(request.h,&available))return false;if(!available)break;size_t old=body.size();body.resize(old+available);DWORD read=0;if(!WinHttpReadData(request.h,body.data()+old,available,&read))return false;body.resize(old+read);if(!read)break;}
  return true;
}
static bool fetchCloudRange(const std::wstring& identity,LONGLONG offset,LONGLONG length,std::vector<BYTE>& bytes) {
  size_t split=identity.find(L'|');if(split==std::wstring::npos)return false;
  std::wstring id=identity.substr(0,split),version=identity.substr(split+1);
  std::wstring api=L"https://onedock.cloud/api/account/sync-download?id="+urlEncode(id);
  if(!version.empty())api+=L"&version="+urlEncode(version);
  std::vector<BYTE> json;DWORD code=0;
  if(!httpGet(api,L"Authorization: Bearer "+g_token+L"\r\n",L"",json,code)||code!=200)return false;
  std::wstring response=jsonString(widen(std::string(json.begin(),json.end())),L"url");
  if(response.empty())return false;
  LONGLONG end=offset+length-1;
  std::wstring range=L"Range: bytes="+std::to_wstring(offset)+L"-"+std::to_wstring(end)+L"\r\n";
  if(!httpGet(response,L"",range,bytes,code))return false;
  if(code!=206 && !(code==200&&offset==0))return false;
  if(code==200 && offset==0 && bytes.size()>=static_cast<size_t>(length)){bytes.resize(static_cast<size_t>(length));return true;} return bytes.size()==static_cast<size_t>(length);
}
static void emit(const std::wstring& phase,const std::wstring& message) {
  std::cout<<"{\"type\":\"download\",\"phase\":\""<<narrow(phase)<<"\",\"message\":\""<<narrow(message)<<"\"}"<<std::endl;
}
static void CALLBACK fetchData(const CF_CALLBACK_INFO* info,const CF_CALLBACK_PARAMETERS* params) {
  const auto offset=params->FetchData.RequiredFileOffset.QuadPart;
  const auto requested=params->FetchData.RequiredLength.QuadPart;
  const auto fileSize=info->FileSize.QuadPart;
  const LONGLONG available=fileSize-offset;const LONGLONG wanted=requested<0?available:requested;const LONGLONG length=wanted<available?wanted:available;
  if(length<=0)return;
  std::wstring identity((const wchar_t*)info->FileIdentity,info->FileIdentityLength/sizeof(wchar_t));
  emit(L"started",L"Downloading cloud file");
  std::vector<BYTE> data;
  bool ok=fetchCloudRange(identity,offset,length,data);
  CF_OPERATION_INFO op{};op.StructSize=sizeof(op);op.Type=CF_OPERATION_TYPE_TRANSFER_DATA;op.ConnectionKey=info->ConnectionKey;op.TransferKey=info->TransferKey;op.CorrelationVector=info->CorrelationVector;op.RequestKey=info->RequestKey;
  CF_OPERATION_PARAMETERS args{};args.ParamSize=FIELD_OFFSET(CF_OPERATION_PARAMETERS,TransferData)+sizeof(args.TransferData);args.TransferData.Flags=CF_OPERATION_TRANSFER_DATA_FLAG_NONE;args.TransferData.Offset.QuadPart=offset;args.TransferData.Length.QuadPart=ok?(LONGLONG)data.size():0;args.TransferData.Buffer=ok?data.data():nullptr;args.TransferData.CompletionStatus=ok?static_cast<NTSTATUS>(0):static_cast<NTSTATUS>(HRESULT_FROM_WIN32(ERROR_NETWORK_UNREACHABLE));
  HRESULT hr=CfExecute(&op,&args);
  if(FAILED(hr)||!ok)emit(L"error",L"OneDock could not download this cloud file. Check your connection and sign-in.");
  else emit(L"complete",L"Cloud file is available offline");
}
static void CALLBACK cancelFetch(const CF_CALLBACK_INFO*,const CF_CALLBACK_PARAMETERS*) {}
static HRESULT connectProvider() {
  CF_CALLBACK_REGISTRATION callbacks[]={
    {CF_CALLBACK_TYPE_FETCH_DATA,fetchData},
    {CF_CALLBACK_TYPE_CANCEL_FETCH_DATA,cancelFetch},
    CF_CALLBACK_REGISTRATION_END
  };
  return CfConnectSyncRoot(g_root.c_str(),callbacks,nullptr,CF_CONNECT_FLAG_NONE,&g_connection);
}
static HRESULT registerRoot(const fs::path& root) {
  CF_SYNC_REGISTRATION registration{};registration.StructSize=sizeof(registration);registration.ProviderName=PROVIDER_NAME;registration.ProviderVersion=L"1.0";
  const wchar_t identity[]=L"OneDock.CloudDrive";registration.SyncRootIdentity=(PVOID)identity;registration.SyncRootIdentityLength=sizeof(identity);
  const wchar_t fileIdentity[]=L"OneDock";registration.FileIdentity=(PVOID)fileIdentity;registration.FileIdentityLength=sizeof(fileIdentity);registration.ProviderId=PROVIDER_ID;
  CF_SYNC_POLICIES policies{};policies.StructSize=sizeof(policies);policies.Hydration.Primary=CF_HYDRATION_POLICY_PARTIAL;policies.Hydration.Modifier=CF_HYDRATION_POLICY_MODIFIER_NONE;
  policies.Population.Primary=CF_POPULATION_POLICY_PARTIAL;policies.Population.Modifier=CF_POPULATION_POLICY_MODIFIER_NONE;policies.InSync=CF_INSYNC_POLICY_TRACK_ALL;
  policies.HardLink=CF_HARDLINK_POLICY_NONE;policies.PlaceholderManagement=CF_PLACEHOLDER_MANAGEMENT_POLICY_CREATE_UNRESTRICTED;
  return CfRegisterSyncRoot(root.c_str(),&registration,&policies,CF_REGISTER_FLAG_UPDATE);
}
static HRESULT createPlaceholders(const fs::path& root,const fs::path& manifest) {
  std::ifstream input(manifest,std::ios::binary);if(!input)return HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND);
  std::vector<std::string> lines;std::string line;while(std::getline(input,line))if(!line.empty())lines.push_back(line);
  std::vector<std::vector<BYTE>> identities(lines.size());std::vector<CF_PLACEHOLDER_CREATE_INFO> entries(lines.size());
  for(size_t i=0;i<lines.size();++i){
    size_t a=lines[i].find('\t'),b=a==std::string::npos?a:lines[i].find('\t',a+1),c=b==std::string::npos?b:lines[i].find('\t',b+1);
    if(a==std::string::npos||b==std::string::npos)return E_INVALIDARG;
    std::string type=lines[i].substr(0,a),name=lines[i].substr(a+1,b-a-1),identity=lines[i].substr(b+1,c==std::string::npos?std::string::npos:c-b-1);
    if(name.empty()||name=="."||name==".."||name.find_first_of("/\\")!=std::string::npos)return E_INVALIDARG;
    std::wstring wideName=widen(name);if(wideName.empty())return E_INVALIDARG;
    std::wstring wideIdentity=widen(identity);identities[i].resize(wideIdentity.size()*sizeof(wchar_t));if(!wideIdentity.empty())memcpy(identities[i].data(),wideIdentity.data(),identities[i].size());auto& item=entries[i];item.RelativeFileName=_wcsdup(wideName.c_str());
    item.FileIdentity=identities[i].data();item.FileIdentityLength=(DWORD)identities[i].size();item.Flags=CF_PLACEHOLDER_CREATE_FLAG_MARK_IN_SYNC;
    item.FsMetadata.BasicInfo.FileAttributes=(type=="D")?(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS):FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS;
    item.FsMetadata.FileSize.QuadPart=0;
    if(type!="D"&&c!=std::string::npos){try{item.FsMetadata.FileSize.QuadPart=std::stoll(lines[i].substr(c+1));}catch(...){return E_INVALIDARG;}}
    
  }
  DWORD created=0;HRESULT hr=CfCreatePlaceholders(root.c_str(),entries.data(),(DWORD)entries.size(),CF_CREATE_FLAG_NONE,&created);
  for(auto& item:entries)free((void*)item.RelativeFileName);return hr;
}
int wmain(int argc,wchar_t** argv) {
  if(argc<3){std::wcerr<<L"Usage: onedock-cloud-provider.exe register|unregister|placeholders|serve <sync-root> [manifest.tsv]\n";return 2;}
  std::wstring command=argv[1];fs::path root=argv[2];
  if(command==L"register"){std::error_code ec;fs::create_directories(root,ec);if(ec)return fail(L"Create sync root",HRESULT_FROM_WIN32(ec.value()));HRESULT hr=registerRoot(root);return SUCCEEDED(hr)?0:fail(L"CfRegisterSyncRoot",hr);}
  if(command==L"unregister"){HRESULT hr=CfUnregisterSyncRoot(root.c_str());return SUCCEEDED(hr)?0:fail(L"CfUnregisterSyncRoot",hr);}
  if(command==L"placeholders"&&argc==4){HRESULT hr=createPlaceholders(root,argv[3]);return SUCCEEDED(hr)?0:fail(L"CfCreatePlaceholders",hr);}
  if(command==L"serve"){
    g_root=root.wstring();std::getline(std::wcin,g_token);if(g_token.empty())return 3;
    HRESULT hr=connectProvider();if(FAILED(hr))return fail(L"CfConnectSyncRoot",hr);
    emit(L"ready",L"OneDock Drive connected");
    WaitForSingleObject(g_stop?g_stop:(g_stop=CreateEventW(nullptr,TRUE,FALSE,nullptr)),INFINITE);
    CfDisconnectSyncRoot(g_connection);return 0;
  }
  return 2;
}
