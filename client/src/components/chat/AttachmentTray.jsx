import { useEffect, useRef } from "react";
import { FileText, ImageIcon, LoaderCircle, X } from "lucide-react";
import { describeAttachment } from "../../services/attachmentState.js";

function ImagePreview({ file, sent }) {
  const image = useRef(null);
  const dialog = useRef(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const photo = <img ref={image} alt={file.name} title={file.name} />;
  if (!sent) return photo;
  return (
    <>
      <button type="button" className="attachment-zoom" aria-label={"Enlarge " + file.name}
        onClick={() => {
          dialog.current.querySelector("img").src = image.current.src;
          dialog.current.showModal();
        }}>
        {photo}
      </button>
      <dialog ref={dialog} className="attachment-dialog" aria-label={file.name}
        onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
        <img alt={file.name} />
        <button type="button" aria-label="Close image" onClick={() => dialog.current.close()}>
          <X size={18} />
        </button>
      </dialog>
    </>
  );
}

export default function AttachmentTray({ entries = [], remove, attachments, previews = [], processing }) {
  const sent = Boolean(attachments);
  const items = attachments || entries.map(entry => entry.file);
  if (!items.length) return null;
  return (
    <div className={sent ? "attachment-tray attachment-tray--sent" : "attachment-tray"}>
      {items.map((item, i) => {
        const file = sent ? previews[i] : entries[i].file;
        const status = sent ? "ready" : entries[i].status;
        const { name, image, label, bytes, preview } = describeAttachment(item, file);
        const Icon = image ? ImageIcon : FileText;
        if (sent && preview) return <ImagePreview key={name + i} file={file} sent />;
        return (
          <div className="attachment-chip" key={name + i} title={name} data-status={status}>
            {status === "checking" ? <LoaderCircle className="spin" size={18} /> :
              preview && status === "ready" ? <ImagePreview file={file} /> :
              <span className="attachment-icon"><Icon aria-hidden="true" size={19} /></span>}
            <div>
              <strong>{name}</strong>
              {status === "error" ? <small role="alert">Unreadable file</small> :
                <small>{status === "checking" ? "Checking..." : [label, Number.isFinite(item.size) && bytes].filter(Boolean).join(" · ")}</small>}
              {sent && !processing && <small className="attachment-expiry" title="Reattach to analyze again">
                {image ? "Preview expired" : "Temporary file"}<span className="visually-hidden">. Reattach to analyze again</span>
              </small>}
            </div>
            {!sent && <button type="button" aria-label={"Remove " + name}
              title="Remove attachment" onClick={() => remove(i)}><X size={15} /></button>}
          </div>
        );
      })}
      {!sent && <small>Files go to Gemini for this message only. Signed-in chats keep names, types and sizes.</small>}
    </div>
  );
}
