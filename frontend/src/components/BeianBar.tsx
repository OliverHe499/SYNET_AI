// 备案展示区：ICP 备案号（工信部规定页面可见 + 链接官方备案系统）。公安备案后续补。
const ICP = '粤ICP备2026087271号';

// 公安联网备案（拿到后填这两项即自动显示警徽+号+链接）：
const POLICE: { code: string; text: string } | null = null;
// 例：{ code: '44xxxxxxxxxxxx', text: '粤公网安备 44xxxxxxxxxxxx号' }

export default function BeianBar() {
  return (
    <div className="beian-bar">
      <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer noopener">{ICP}</a>
      {POLICE && (
        <a
          className="beian-police"
          href={`https://beian.mps.gov.cn/#/query/webSearch?code=${POLICE.code}`}
          target="_blank"
          rel="noreferrer noopener"
        >
          <img src="/beian-police.png" alt="" width={14} height={14} />
          {POLICE.text}
        </a>
      )}
    </div>
  );
}
