using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
using System.Collections.Generic;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
using Map = System.Collections.Generic.Dictionary<string, object>;

[assembly:System.Reflection.AssemblyTitle("布尔函数实验室 · WebView2")]
[assembly:System.Reflection.AssemblyProduct("Boolean Function Lab")]
[assembly:System.Reflection.AssemblyVersion("2.2.0.10")]

namespace BooleanLab {
internal sealed partial class Host : Form {
    const string Origin = "https://lab.local/";
    static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Test = Environment.GetEnvironmentVariable("BFL_WV_TEST");
#if DESKTOP_TEST
    static readonly bool MockDialogs=false;
#else
    static readonly bool MockDialogs=!String.IsNullOrEmpty(Test);
#endif
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);
    static readonly StringComparer IgnoreCase = StringComparer.OrdinalIgnoreCase;
    readonly WebView2 view = new WebView2();
    readonly HashSet<string> inputs = new HashSet<string>(IgnoreCase);
    readonly HashSet<string> work = new HashSet<string>(IgnoreCase);
    readonly HashSet<string> outputs = new HashSet<string>(IgnoreCase);
    readonly HashSet<string> saved = new HashSet<string>(IgnoreCase);
    readonly HashSet<string> saveTargets = new HashSet<string>(IgnoreCase);
    readonly string documents = String.IsNullOrEmpty(Test) ?
        Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments) : Path.Combine(Test,"Documents");
    readonly string settings;
    static JavaScriptSerializer Json() { return new JavaScriptSerializer{MaxJsonLength=Int32.MaxValue,RecursionLimit=80}; }
    static string Str(Map map,string key) {
        object v;
        return map.TryGetValue(key,out v) && v!=null ? v.ToString() : "";
    }
    static bool Yes(Map map,string key) { return Str(map,key)=="True"; }
    static string Full(string path) {
        if(String.IsNullOrEmpty(path)||!Path.IsPathRooted(path)) throw new IOException("需要绝对路径。");
        return Path.GetFullPath(path);
    }
    static string Ext(string file) {return Path.GetExtension(file).ToLowerInvariant();}
    static string FilePath(Map a) {return Full(Str(a,"file"));}
    static string Folder(Map a) {return Full(Str(a,"folder"));}
    static bool Inside(string name,string parent) {
        return name.StartsWith(parent.TrimEnd('\\')+"\\", StringComparison.OrdinalIgnoreCase);
    }
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    [STAThread] static void Main() {
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Host());
    }
    Host() {
        Text="布尔函数实验室 · WebView2";
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition=FormStartPosition.CenterScreen;
        var screen=Screen.PrimaryScreen.WorkingArea;
        Size=new Size(Math.Min(1480,screen.Width),Math.Min(940,screen.Height));
        MinimumSize=new Size(Math.Min(1080,screen.Width),Math.Min(700,screen.Height));
        view.Dock=DockStyle.Fill;
        Controls.Add(view);
        var baseDir=String.IsNullOrEmpty(Test)?Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData):Test;
        var profile=Path.Combine(baseDir,"布尔函数安全性分析","output-folders.json");
        var alternative=Path.Combine(baseDir,"boolean-function-lab","output-folders.json");
        settings=File.Exists(profile) && !File.Exists(alternative)?profile:alternative;
        if(MockDialogs) { ShowInTaskbar=false; Opacity=0; }
        Shown+=async delegate { await Init(); };
        FormClosing+=delegate { StopAll(); };
        FormClosed+=delegate { foreach(string dir in work.ToArray()) Cleanup(dir); };
    }
    async Task Init() {
        try {
            var profile=String.IsNullOrEmpty(Test)?Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"BooleanFunctionLab","WebView2"):Path.Combine(Test,"wv-profile");
            var env=await CoreWebView2Environment.CreateAsync(null,profile);
            await view.EnsureCoreWebView2Async(env);
            var core=view.CoreWebView2;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.AreDefaultContextMenusEnabled=true;
            core.ContextMenuRequested+=(s,e)=>{
                var items=e.MenuItems;
                for(int i=items.Count-1;i>=0;--i) {
                    switch(items[i].Name) {
                        case "undo": case "redo": case "cut": case "copy":
                        case "paste": case "pasteAsPlainText": case "selectAll": break;
                        default: items.RemoveAt(i); break;
                    }
                }
                e.Handled=items.Count==0;
            };
            core.Settings.AreHostObjectsAllowed=false;
            core.Settings.IsStatusBarEnabled=false;
            core.SetVirtualHostNameToFolderMapping("lab.local",Path.Combine(Root,"www"),CoreWebView2HostResourceAccessKind.DenyCors);
            core.NavigationStarting+=(s,e)=>{e.Cancel=e.Uri!=Origin+"index.html";};
            core.NewWindowRequested+=(s,e)=>{e.Handled=true;};
            core.DownloadStarting+=(s,e)=>{e.Cancel=true;};
            core.WebMessageReceived+=HandleMessage;
            core.NavigationCompleted+=async (s,e)=>{
                if(!e.IsSuccess){Fail("界面加载失败，"+e.WebErrorStatus);return;}
#if DESKTOP_TEST
                if(!String.IsNullOrEmpty(Test))await DesktopTest();
#else
                if(MockDialogs)await Smoke();
#endif
            };
            core.Navigate(Origin+"index.html");
        } catch (Exception e) {
            Fail("无法启动界面，请检查 Microsoft Edge WebView2 Runtime 是否已安装。\r\n"+e.Message);
        }
    }
    void Fail(string message) {
        if(!String.IsNullOrEmpty(Test)) {
            Directory.CreateDirectory(Test);
            File.WriteAllText(Path.Combine(Test,"error.txt"),message,Utf8);
        } else MessageBox.Show(message,Text,MessageBoxButtons.OK,MessageBoxIcon.Error);
        Close();
    }
    async void HandleMessage(object sender,CoreWebView2WebMessageReceivedEventArgs e) {
        if(e.Source!=Origin+"index.html") return;
        var reply=new Map();
        try {
            var msg=Json().Deserialize<Map>(e.WebMessageAsJson);
            reply["id"]=msg["id"];
            var data=(Map)msg["params"];
            var op=Str(msg,"op");
            if(op=="smoke" && !String.IsNullOrEmpty(Test)) {await EndSmoke(data);return;}
            if(op=="drop") {
                var file=e.AdditionalObjects.OfType<CoreWebView2File>().SingleOrDefault();
                if(file==null)throw new IOException("请拖入本地文件，或点击浏览选择文件。");
                reply["value"]=Register(file.Path);
            } else reply["value"]=await Dispatch(op,data);
        } catch (Exception error) {
            reply["error"]=error.Message;
            if(error is IOException && ((error.HResult & 65535)==80 || (error.HResult & 65535)==183)) reply["code"]="EEXIST";
        }
        if(!IsDisposed && !view.IsDisposed && view.CoreWebView2!=null)
            view.CoreWebView2.PostWebMessageAsJson(Json().Serialize(reply));
    }
    async Task<object> Dispatch(string op,Map a) {
        switch(op) {
        case "documents":return documents;
        case "folder":return SelectFolder(Str(a,"mode"),Str(a,"action"));
        case "validate":{
            if(!IgnoreCase.Equals(Preference(Str(a,"mode")),Folder(a))) throw new IOException("请重新选择保存位置。");
            var warning=Problem(Folder(a));
            if(warning!="") throw new IOException(warning);
            outputs.Add(Folder(a));return true;}
        case "pick":return Pick(Str(a,"count")=="2");
        case "stat":return new FileInfo(Readable(FilePath(a))).Length;
        case "read":case "prefix":{
            var file=Readable(FilePath(a));
            using(var stream=File.OpenRead(file)){
                if(op=="read" && stream.Length>2097152) throw new IOException("文件过大，请使用原生 TXT。");
                using(var reader=new BinaryReader(stream)) return Convert.ToBase64String(reader.ReadBytes(op=="prefix"?8192:(int)stream.Length));
            }}
        case "temp":{
            var dir=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"bf-input-"+Guid.NewGuid().ToString("N"))).FullName;
            work.Add(dir);return dir;}
        case "cleanup":Cleanup(Folder(a));return true;
        case "mkdir":Directory.CreateDirectory(AllowedOutput(Folder(a)));return true;
        case "unpack":{
            var src=Readable(Full(Str(a,"source")));
            var file=TempFile(FilePath(a));
            await Task.Run(()=>Unpack(src,file,Yes(a,"vector"),int.Parse(Str(a,"m"))));return true;}
        case "run":return await Analyze(Str(a,"mode"),(Map)a["request"]);
        case "count":return await Count(a["args"]);
        case "cancel":return Cancel();
        case "save":return ChooseSave((Map)a["options"],Str(a,"folder"));
        case "write":Write(a);return true;
        case "open":{
            string file=FilePath(a);
            if(!(saved.Contains(file)||outputs.Contains(file))) throw new IOException("只能打开本次生成的文件或结果目录。");
            Process.Start(new ProcessStartInfo(file){UseShellExecute=true});return true;}
        default:throw new ArgumentException("未知操作。");
        }
    }
}
}
