import React, { useEffect, useRef } from 'react';
import DiffViewerModal from '../DiffViewerModal';

export default function AssistantChangeReview(props) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} aria-label="Review AI changes" className="bg-transparent border-0 p-0 max-w-none max-h-none w-full h-full" onCancel={event => { event.preventDefault(); props.onReject(); }}>
    <DiffViewerModal {...props} originalLabel="Original" formatOnAccept={false}/>
  </dialog>;
}
