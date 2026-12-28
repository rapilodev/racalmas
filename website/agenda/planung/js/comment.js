if (window.namespace_comment_js) throw "stop"; window.namespace_comment_js = true;
"use strict";

function showCommentsByAge(age){
    var url='comment.cgi?';
    url += '&action=show';
    url += '&project_id='+getProjectId();
    url += '&studio_id='+getStudioId();
    url += '&last_hours='+age;
    window.location.href=url;
}

function showEventComments(eventId){
    var elemId="event_"+eventId+"_comments";
    var element=$("#"+elemId);

    if (element.css('display')=='none'){
        loadComments(eventId, function(){
            scrollToComment(eventId);
        });
    }else{
        hideComments(elemId);
    }
    return false;
}

function loadComments(eventId, callback){
    var url='comment.cgi?';
    url += '&action=show';
    url += '&project_id='+getProjectId();
    url += '&studio_id='+getStudioId();
    url += '&event_id='+eventId;
    url += '&fragment=1';      // nur die Liste, ohne Seitenkopf und Skripte
    var elemId="event_"+eventId+"_comments";
    var element=$("#"+elemId);

    element.load(
        url,
        function(){
            showComments(elemId);

            if(callback!=null){
                callback();
            }
        }
    );
}

function showComments(elemId){
    var element=$("#"+elemId);
    if(element.is("tr")){
        element.css("display","table-row");
        return;
    }else{
        element.slideDown('fast');
    }
}

function hideComments(elemId){

    var element=$("#"+elemId);
    if(element.is("tr")){
        element.css("display","none");
        element.empty();
        return;
    }else{
        element.slideUp("fast",function(){
            element.empty();
        });
    }
}

function scrollToComment(eventId){
    document.getElementById('event_' + eventId + '_comments')?.scrollIntoView({ block: 'nearest', behavior: motionBehavior() });
}

// Status setzen (schreibend, daher POST), danach die Liste der Sendung neu laden
async function setCommentStatus(action, field, commentId, eventId, status) {
    const result = await postJson('comment.cgi', {
        action, [field]: status,
        project_id: getProjectId(), studio_id: getStudioId(),
        event_id: eventId, comment_id: commentId
    });
    if (!result) return false;
    loadComments(eventId, () => scrollToComment(eventId));
    return false;
}

function setCommentStatusRead(commentId, eventId, status) {
    return setCommentStatus('set_read', 'read_status', commentId, eventId, status);
}

function setCommentStatusLock(commentId, eventId, status) {
    return setCommentStatus('set_lock', 'lock_status', commentId, eventId, status);
}

// init function
window.calcms??={};
window.calcms.init_comment = function(el){
}
