using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace BooleanLab {
// Test build only. Retain all original HGLOBAL formats in memory. Never log clipboard content.
internal sealed class ClipboardGuard : IDisposable {
    [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool CloseClipboard();
    [DllImport("user32.dll")] static extern bool EmptyClipboard();
    [DllImport("user32.dll")] static extern uint EnumClipboardFormats(uint last);
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint format);
    [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format,IntPtr memory);
    [DllImport("kernel32.dll")] static extern UIntPtr GlobalSize(IntPtr h);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr h);
    [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr h);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint flags,UIntPtr size);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalFree(IntPtr h);
    readonly List<KeyValuePair<uint,byte[]>> original=new List<KeyValuePair<uint,byte[]>>();
    readonly IntPtr owner;
    uint last;
    bool changed;
    public bool Restored {get;private set;}
    void Open() {
        for(int i=0;i<30;i++){ if(OpenClipboard(owner))return;Thread.Sleep(20); }
        throw new Exception("clipboard busy");
    }
    static byte[] Bytes(uint f){
        IntPtr block=GetClipboardData(f);
        ulong len=GlobalSize(block).ToUInt64();
        if(len==0 || len>16777216)throw new Exception("clipboard cannot be preserved safely");
        var ptr=GlobalLock(block);
        if(ptr==IntPtr.Zero)throw new Exception("clipboard lock");
        try {var a=new byte[(int)len];Marshal.Copy(ptr,a,0,a.Length);return a;}
        finally {GlobalUnlock(block);}
    }
    public ClipboardGuard(IntPtr owner){
        this.owner=owner;
        Open();
        try {
            for(uint f=EnumClipboardFormats(0); f!=0; f=EnumClipboardFormats(f)) {
                if(f<49152 && f!=1 && f!=7 && f!=13 && f!=16) throw new Exception("clipboard contains a non-text object");
                original.Add(new KeyValuePair<uint,byte[]>(f,Bytes(f)));
            }
            last=GetClipboardSequenceNumber();
        } finally {CloseClipboard();}
    }
    public void Check(){
        if(GetClipboardSequenceNumber()!=last)throw new Exception("clipboard changed by another program");
    }
    public void Put(string value){
        Check();
        Clipboard.SetText(value);
        Accept(value);
    }
    public void Accept(string expected){
        var seq=GetClipboardSequenceNumber();
        var text=Clipboard.GetText().Replace("\r\n","\n");
        if(text!=expected.Replace("\r\n","\n"))throw new Exception("clipboard mismatch");
        last=seq;changed=true;
    }
    public void Dispose(){
        if(!changed){Restored=true;return;}
        Open();
        try {
            Check();
            if(!EmptyClipboard())throw new Exception("clipboard restore");
            foreach(var pair in original){
                var bytes=pair.Value;
                var mem=GlobalAlloc(0x42,new UIntPtr((uint)bytes.Length));
                var ptr=GlobalLock(mem);
                if(ptr==IntPtr.Zero)throw new Exception("clipboard allocation");
                try {Marshal.Copy(bytes,0,ptr,bytes.Length);}finally{GlobalUnlock(mem);}
                if(SetClipboardData(pair.Key,mem)==IntPtr.Zero){GlobalFree(mem);throw new Exception("format restoration");}
            }
            foreach(var pair in original){
                var check=Bytes(pair.Key);
                if(check.Length<pair.Value.Length)throw new Exception("clipboard length");
                for(int i=0;i<pair.Value.Length;i++)if(check[i]!=pair.Value[i])throw new Exception("clipboard verification");
            }
            Restored=true;
        } finally { CloseClipboard(); }
    }
}
}
