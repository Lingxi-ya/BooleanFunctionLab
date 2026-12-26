using System;
using System.Drawing;
using System.IO;
using System.Text;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Diagnostics;
using Microsoft.Web.WebView2.Core;

namespace BooleanLab {
internal sealed partial class Host {
    delegate bool EnumProc(IntPtr h,IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc,IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent,EnumProc proc,IntPtr p);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder text,int len);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr w,string text);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,int msg,IntPtr w,IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flags);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int show);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags,uint x,uint y,uint data,UIntPtr extra);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vkey);
    static string ClassName(IntPtr h){
        var s=new StringBuilder(160);GetClassName(h,s,160);return s.ToString();
    }
    static IntPtr FindDialog(){
        int current=Process.GetCurrentProcess().Id;
        var result=IntPtr.Zero;
        EnumWindows((h,p)=>{
            int pid; GetWindowThreadProcessId(h,out pid);
            if(pid==current && IsWindowVisible(h) && ClassName(h)=="#32770"){result=h;return false;}
            return true;
        },IntPtr.Zero);
        return result;
    }
    static void Dismiss(IntPtr h,int command){PostMessage(h,273,(IntPtr)command,IntPtr.Zero);}
    readonly List<string> checks=new List<string>();
    void Record(string s){
        checks.Add(s);
        File.AppendAllText(Path.Combine(Test,"checks.log"),s+"\r\n",Utf8);
    }
    async Task<string> Eval(string script){
        return await view.CoreWebView2.ExecuteScriptAsync(script);
    }
    string Element(string selector){return "document.querySelector("+Json().Serialize(selector)+")";}
    async Task WaitFor(string expr,int timeout=4200){
        var watch=Stopwatch.StartNew();
        while(watch.ElapsedMilliseconds<timeout){
            if(await Eval("Boolean("+expr+")")=="true")return;
            await Task.Delay(75);
        }
        throw new Exception("Timeout: "+expr);
    }
    async Task ClickElement(string selector) {
        var el=Element(selector);
        await WaitFor(el+" && !"+el+".disabled");
        await Eval(el+".click()");
        await Task.Delay(160);
    }
    async Task Dialog(string selector,string path,bool folder=false) {
        var handler=Task.Run(()=>{
            var w=Stopwatch.StartNew();
            var h=IntPtr.Zero;
            while(w.ElapsedMilliseconds<7000 && (h=FindDialog())==IntPtr.Zero)Thread.Sleep(50);
            if(h==IntPtr.Zero)throw new Exception("No native dialog for "+selector);
            Thread.Sleep(350);
            if(path==null)Dismiss(h,2);
            else {
                if(folder) {
                    SendMessage(h,0x467,(IntPtr)1,path);
                } else {
                    var edit=IntPtr.Zero;
                    EnumChildWindows(h,(c,t)=>{
                        if(ClassName(c)=="Edit" && IsWindowVisible(c)){edit=c;return false;}
                        return true;
                    },IntPtr.Zero);
                    if(edit==IntPtr.Zero){Dismiss(h,2);throw new Exception("Native filename field not found");}
                    SendMessage(edit,12,IntPtr.Zero,path);
                }
                Thread.Sleep(230);
                Dismiss(h,1);
            }
            for(int n=0;n<70;n++){
                if(FindDialog()==IntPtr.Zero)return;
                Thread.Sleep(60);
            }
            for(int n=0;n<4;n++){
                var m=FindDialog(); if(m==IntPtr.Zero)break;
                Dismiss(m,2);Thread.Sleep(150);
            }
            throw new Exception("Native dialog did not accept "+selector);
        });
        await ClickElement(selector);
        await handler;
        await Task.Delay(300);
    }
    void ActivateSelf(){
        ShowWindow(Handle,9); BringToFront();
        Activate();SetForegroundWindow(Handle);view.Focus();
        if(GetForegroundWindow()!=Handle)throw new Exception("Desktop focus unavailable: "+(GetForegroundWindow()==IntPtr.Zero?"no foreground":"inactive")+"");
    }
    async Task<Point> At(string selector){
        await Eval(Element(selector)+".scrollIntoView({block:'center',behavior:'instant'})");
        await Task.Delay(220);
        var raw=await Eval("(()=>{const b="+Element(selector)+".getBoundingClientRect();return [Math.round((b.left+b.width/2)*devicePixelRatio),Math.round((b.top+b.height/2)*devicePixelRatio)]})()");
        var xy=Json().Deserialize<int[]>(raw);
        var p=view.PointToScreen(new Point(xy[0],xy[1]));
        if(GetAncestor(WindowFromPoint(p),2)!=Handle)throw new Exception("Test target obscured");
        return p;
    }
    void SafeMouse(){
        if(GetForegroundWindow()!=Handle || (GetAsyncKeyState(1)&0x8000)!=0)throw new Exception("User input or focus change");
    }
    async Task PhysicalClick(string selector){
        var pos=await At(selector);
        SafeMouse();
        Cursor.Position=pos;
        mouse_event(2,0,0,0,UIntPtr.Zero);
        mouse_event(4,0,0,0,UIntPtr.Zero);
        await Task.Delay(300);
    }
    async Task Drag(string selector,params string[] files){
        ActivateSelf();
        var target=await At(selector);
        var source=view.PointToScreen(new Point(50,45));
        var names=new StringCollection();
        names.AddRange(files);
        var data=new DataObject();
        data.SetFileDropList(names);
        SafeMouse();
        if(GetAncestor(WindowFromPoint(source),2)!=Handle)throw new Exception("Test origin obscured");
        Cursor.Position=source;
        mouse_event(2,0,0,0,UIntPtr.Zero);
        await Task.Delay(100);
        var move=Task.Run(()=>{
            try{
                Thread.Sleep(120);
                for(int i=1;i<=16;i++){
                    Cursor.Position=new Point(source.X+(target.X-source.X)*i/16,source.Y+(target.Y-source.Y)*i/16);
                    Thread.Sleep(20);
                }
                Thread.Sleep(250);
            } finally {mouse_event(4,0,0,0,UIntPtr.Zero);}
        });
        var effect=DoDragDrop(data,DragDropEffects.Copy);
        await move;
        await Task.Delay(420);
        if(effect!=DragDropEffects.Copy)throw new Exception("OLE drop effect "+effect);
    }
    async Task Paste(string selector,string value,ClipboardGuard guard){
        await PhysicalClick(selector);
        guard.Check();
        SafeMouse();
        SendKeys.SendWait("^a");
        SafeMouse();
        SendKeys.SendWait("^v");
        await WaitFor(Element(selector)+".value==="+Json().Serialize(value));
        await Task.Delay(360);
    }
    async Task MenuPaste(string selector, string expected, ClipboardGuard guard) {
        await PhysicalClick(selector);
        SafeMouse(); SendKeys.SendWait("^a");
        guard.Check();
        bool found=false;
        EventHandler<CoreWebView2ContextMenuRequestedEventArgs> handler=(s,e)=>{
            e.Handled=true;
            var paste=e.MenuItems.FirstOrDefault(item=>item.Name=="paste" && item.IsEnabled);
            if(paste!=null) { found=true; e.SelectedCommandId=paste.CommandId; }
        };
        view.CoreWebView2.ContextMenuRequested+=handler;
        try {
            SafeMouse();
            mouse_event(8,0,0,0,UIntPtr.Zero);
            mouse_event(16,0,0,0,UIntPtr.Zero);
            await Task.Delay(600);
            if(!found)throw new Exception("No paste command in context menu");
            await WaitFor(Element(selector)+".value==="+Json().Serialize(expected));
        } finally { view.CoreWebView2.ContextMenuRequested-=handler; }
    }
    async Task TestClipboard(){
        ActivateSelf();
        var guard=new ClipboardGuard(Handle);
        try {
            await ClickElement(".sidebar-nav button:nth-child(1)");
            await ClickElement(".guide-link");
            var expected=Json().Deserialize<string>(await Eval("document.querySelector('.guide-example code').textContent"));
            guard.Check();
            await PhysicalClick(".guide-example-head button");
            guard.Accept(expected);
            Record("clipboard.copy.sample");
            await ClickElement(".guide-back");
            await ClickElement(".paste-switch button");
            await Paste("textarea",expected,guard);
            await WaitFor("document.querySelector('.format-note')?.textContent.includes('2 元')");
            Record("paste.scalar");
            guard.Put("x1+x2");
            await MenuPaste("textarea","x1+x2",guard);
            await WaitFor("document.querySelector('.format-note')?.textContent.includes('2 元')");
            Record("paste.context.menu");
            await ClickElement(".sidebar-nav button:nth-child(2)");
            await ClickElement(".paste-switch button");
            string text="x1,x2,y1,y2\n0,0,0,0\n0,1,1,0\n1,0,0,1\n1,1,1,1";
            guard.Put(text);
            await Paste("textarea",text,guard);
            await WaitFor("document.querySelector('.format-note')?.textContent.includes('2 → 2')");
            Record("paste.vector.table");
            await ClickElement(".sidebar-nav button:nth-child(3)");
            await ClickElement(".ms-inputs .selection-actions button");
            guard.Put("001");
            await Paste(".ms-page textarea","001",guard);
            await WaitFor("document.querySelector('.ms-page .format-note.invalid') && document.querySelector('.ms-page .run-button').disabled");
            Record("paste.invalid.blocked");
            guard.Put("0000000000000000");
            await Paste(".ms-page textarea","0000000000000000",guard);
            await ClickElement(".ms-page .run-button");
            await WaitFor("document.querySelectorAll('.ms-results tbody tr').length===2");
            Record("paste.mspace");
            guard.Check();
            await PhysicalClick(".ms-results .selection-actions button");
            guard.Accept("维数 m\tM 子空间个数\n1\t15\n2\t35");
            Record("clipboard.copy.counts");
        }finally{guard.Dispose();if(guard.Restored)Record("clipboard.restored");}
    }
    async Task DesktopTest(){
        var cursor=Cursor.Position;
        var errors=new List<string>();
        try{
            await Task.Delay(460);
            ShowWindow(Handle,9); BringToFront();Activate();view.Focus();
            await Task.Delay(350);
            var dir=Directory.CreateDirectory(Path.Combine(Test,"测试 数据")).FullName;
            string f=Path.Combine(dir,"布尔 函数.csv"),g=Path.Combine(dir,"函数乙.anf"),
                v=Path.Combine(dir,"向量 输入.json"),h=Path.Combine(dir,"测 试.hex");
            var bad=Path.Combine(dir,"文件.xyz");
            File.WriteAllText(bad,"0110",Utf8);
            File.WriteAllText(f,"0,1,1,0",Utf8); File.WriteAllText(g,"x1+x2",Utf8);
            File.WriteAllText(v,"[0,2,1,3]",Utf8); File.WriteAllText(h,"0x6",Utf8);
            try{
                await Dialog(".browse-button",f);
                await WaitFor("document.querySelector('.file-drop strong').textContent==='布尔 函数.csv'");
                await WaitFor("document.querySelector('.format-note')?.textContent.includes('2 元')");
                Record("open.scalar.chinese");
                await Dialog(".browse-button",null);
                await WaitFor("document.querySelector('.file-drop strong').textContent==='布尔 函数.csv'");
                Record("open.cancel");
                await ClickElement(".mode-switch button:nth-child(2)");
                await Dialog(".browse-button","\""+f+"\" \""+g+"\"");
                await WaitFor("document.querySelectorAll('.file-drop.filled').length===2");
                Record("open.pair");
            } catch(Exception e){errors.Add("open "+e.Message);}
            try {
                await ClickElement(".mode-switch button:first-child");
                await Drag(".file-drop",g);
                await WaitFor("document.querySelector('.file-drop strong').textContent==='函数乙.anf'");
                Record("drop.anf");
                await Drag(".file-drop",bad);
                await WaitFor("document.querySelector('.error-banner')?.textContent.includes('TXT') && !document.querySelector('.file-drop.filled') && document.querySelector('.run-button').disabled");
                Record("drop.invalid.clear");
                await ClickElement(".mode-switch button:nth-child(2)");
                await Drag(".file-drop",f,h,g);
                await WaitFor("document.querySelector('.error-banner')?.textContent.includes('两份')");
                Record("drop.pair.limit");
                await Drag(".file-drop",f,h);
                await WaitFor("document.querySelectorAll('.file-drop.filled').length===2");
                await ClickElement(".run-button");
                await WaitFor("document.querySelector('.result-section')");
                Record("drop.pair.run");
            } catch(Exception e){errors.Add("drop "+e.Message);}
            await ClickElement(".sidebar-nav button:nth-child(2)");
            try{
                await Dialog(".dropzone button",v);
                await WaitFor("document.querySelector('.format-note')?.textContent.includes('2 → 2')");
                Record("open.vector");
            } catch(Exception e){errors.Add("vector "+e.Message);}
            try{
                await Drag(".dropzone",v,g);
                await WaitFor("document.querySelector('.multi-page .error')?.textContent.includes('一份') && document.querySelector('.action button').disabled");
                Record("drop.vector.limit");
                await Drag(".dropzone",v);
                await WaitFor("document.querySelector('.drop-copy strong').textContent==='向量 输入.json'");
                Record("drop.vector");
            } catch(Exception e){errors.Add("vector drop "+e.Message);}
            try{
                await Dialog(".save-location button",dir,true);
                await WaitFor("document.querySelector('.save-path').textContent==="+Json().Serialize(dir));
                Record("folder.pick");
            } catch(Exception e){errors.Add("folder "+e.Message);}
            try{
                await ClickElement(".action button");
                await WaitFor("document.querySelector('.report-actions')");
                var file=Path.Combine(dir,"我的 自选报告.xlsx");
                await Dialog(".report-actions .save-line button:nth-last-child(2)",file);
                if(!File.Exists(file))throw new Exception("xlsx missing");
                Record("save.excel");
                await Dialog(".report-actions .save-line button:last-child",null);
                Record("save.cancel");
                foreach(var ext in new[]{"txt","json"}) {
                    var dest=Path.Combine(dir,"我的 自选报告."+ext);
                    await Dialog(".report-actions .save-line button:last-child",dest);
                    await WaitFor("document.querySelector('.report-actions .save-path').textContent==="+Json().Serialize(dest));
                    if(!File.Exists(dest))throw new Exception(ext+" missing");
                    Record("save."+ext);
                }
            } catch(Exception e){errors.Add("save "+e.Message);}
            await ClickElement(".sidebar-nav button:nth-child(3)");
            try{
                await Dialog(".ms-page .browse-button",f);
                await WaitFor("document.querySelector('.ms-page .file-drop strong').textContent==='布尔 函数.csv'");
                Record("open.mspace");
                await Drag(".ms-page .file-drop",bad);
                await WaitFor("document.querySelector('.ms-error')?.textContent.includes('TXT') && document.querySelector('.ms-page .run-button').disabled");
                Record("drop.mspace.invalid");
                await Drag(".ms-page .file-drop",h);
                await WaitFor("document.querySelector('.ms-page .file-drop strong').textContent==='测 试.hex'");
                Record("drop.mspace");
            } catch(Exception e){errors.Add("mspace "+e.Message);}
            try{await TestClipboard();}catch(Exception e){errors.Add("clipboard "+e.Message);}
        }catch(Exception e){errors.Add(e.Message);}
        finally{
            Cursor.Position=cursor;
            File.WriteAllText(Path.Combine(Test,"desktop.json"),Json().Serialize(new {checks=checks,errors=errors}),Utf8);
            Close();
        }
    }
}
}
